import { SCAN_PROGRESS_COPY, type ScanProgressStage } from "@repo/core";
import { isValidObjectId, Scan } from "@repo/db";
import {
  ANON_ID_RE,
  authenticate,
  corsHeaders,
  errorResponse,
  HttpError,
  preflight,
  enforceRateLimit,
  hashIp,
  clientIp,
} from "@/lib/http";
import { toPublicScan } from "@/lib/scans";

export const OPTIONS = preflight;
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const POLL_MS = 400;
const HEARTBEAT_MS = 15_000;
const TIMEOUT_MS = 110_000;

/**
 * Server-Sent Events for one scan. EventSource can't send headers, so the publishable key and
 * anonId come as query params (?key=…&anonId=…).
 *
 * Events: `progress` {stage, message} · `result` {scan} · `failed` {scan} · `timeout`.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/scans/[id]/events">) {
  let cors: Record<string, string> = {};
  try {
    const { id } = await ctx.params;
    const auth = await authenticate(request);
    cors = corsHeaders(request, auth);
    await enforceRateLimit(`sse:${hashIp(clientIp(request))}`, 600, 3600);
    const anonId = new URL(request.url).searchParams.get("anonId");
    if (
      !isValidObjectId(id) ||
      (auth.kind === "PUBLISHABLE" && (!anonId || !ANON_ID_RE.test(anonId)))
    ) {
      throw new HttpError(404, "not_found", "Scan not found.");
    }
    const filter: Record<string, unknown> = { _id: id, brandId: auth.brand._id };
    if (auth.kind === "PUBLISHABLE") filter.anonId = anonId;
    if (!(await Scan.exists(filter))) throw new HttpError(404, "not_found", "Scan not found.");

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        const send = (event: string, data: unknown) => {
          if (!closed)
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
            );
        };
        const close = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        };
        const heartbeat = setInterval(() => {
          if (!closed) controller.enqueue(encoder.encode(`: ping\n\n`));
        }, HEARTBEAT_MS);
        request.signal.addEventListener("abort", close);

        controller.enqueue(encoder.encode("retry: 2000\n\n"));
        const deadline = Date.now() + TIMEOUT_MS;
        let lastStage = "";
        while (!closed && Date.now() < deadline) {
          const scan = await Scan.findOne(filter).lean();
          if (!scan) {
            send("failed", { error: "Scan not found." });
            break;
          }
          if (scan.progress !== lastStage && scan.status === "PROCESSING") {
            lastStage = scan.progress;
            send("progress", {
              stage: scan.progress,
              message: SCAN_PROGRESS_COPY[scan.progress as ScanProgressStage],
            });
          }
          if (scan.status === "COMPLETED") {
            send("result", { scan: toPublicScan(scan) });
            break;
          }
          if (scan.status === "FAILED" || scan.status === "REJECTED") {
            send("failed", { scan: toPublicScan(scan) });
            break;
          }
          await new Promise((r) => setTimeout(r, POLL_MS));
        }
        if (!closed && Date.now() >= deadline) send("timeout", {});
        close();
      },
    });

    return new Response(stream, {
      headers: {
        ...cors,
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      },
    });
  } catch (err) {
    return errorResponse(err, cors);
  }
}
