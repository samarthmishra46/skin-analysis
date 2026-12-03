import { after } from "next/server";
import { recommendProducts } from "@repo/ai";
import type { SkinAnalysis } from "@repo/core";
import { isValidObjectId, Recommendation, Scan } from "@repo/db";
import { loadCatalogItems } from "@/lib/catalog";
import { loadKb } from "@/lib/knowledge";
import {
  ANON_ID_RE,
  authenticate,
  corsHeaders,
  errorResponse,
  HttpError,
  json,
  preflight,
  enforceRateLimit,
  hashIp,
  clientIp,
} from "@/lib/http";

export const OPTIONS = preflight;
export const maxDuration = 60;

/** How long a request waits for the ranking before answering 202 "pending". */
const WAIT_MS = 6_000;
/** A ranking that hasn't finished by then is considered dead and may be restarted. */
const PENDING_MS = 90_000;
/** Client poll interval hint. */
const RETRY_AFTER_MS = 2_000;

const sleep = (ms: number) => new Promise<null>((res) => setTimeout(() => res(null), ms));

/**
 * Ranked routine from the brand's catalog. Cached per (scan, catalogVersion).
 *
 * Ranking can take 20–40 s with a live model, longer than proxies (Shopify app proxy) and
 * hosts may keep a request open, so it is asynchronous: the first request claims the job and
 * waits up to WAIT_MS; if the ranking isn't done it answers 202 `{status:"pending"}` and the
 * work continues in `after()`. Clients repeat the POST until they get 200. Concurrent
 * requests never start a second ranking (pending marker on the Recommendation document).
 */
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/scans/[id]/recommendations">,
) {
  let cors: Record<string, string> = {};
  try {
    const { id } = await ctx.params;
    const auth = await authenticate(request);
    cors = corsHeaders(request, auth);
    await enforceRateLimit(`recs:${hashIp(clientIp(request))}`, 300, 3600);
    if (!isValidObjectId(id)) throw new HttpError(404, "not_found", "Scan not found.");
    const filter: Record<string, unknown> = { _id: id, brandId: auth.brand._id };
    if (auth.kind === "PUBLISHABLE") {
      const anonId = request.headers.get("x-anon-id");
      if (!anonId || !ANON_ID_RE.test(anonId))
        throw new HttpError(404, "not_found", "Scan not found.");
      filter.anonId = anonId;
    }
    const scan = await Scan.findOne(filter).select("status result").lean();
    if (!scan) throw new HttpError(404, "not_found", "Scan not found.");
    if (scan.status !== "COMPLETED" || !scan.result)
      throw new HttpError(409, "scan_not_ready", "The analysis isn't finished yet.");

    const kb = await loadKb();
    // Cache key covers both the catalog and the knowledge base (ingredient rules).
    const catalogVersion = `${auth.brand.catalogVersion ?? 0}:${kb.version}`;
    const key = { scanId: scan._id, catalogVersion };
    const pending = () =>
      json({ status: "pending", retryAfterMs: RETRY_AFTER_MS }, { status: 202 }, cors);

    const existing = await Recommendation.findOne(key).lean();
    if (existing?.result) return json({ recommendations: existing.result, cached: true }, {}, cors);
    if (existing?.pendingUntil && existing.pendingUntil > new Date()) return pending();

    // Claim the job. A concurrent claim hits the unique index → someone else is ranking.
    const now = new Date();
    try {
      await Recommendation.updateOne(
        {
          ...key,
          result: { $exists: false },
          $or: [{ pendingUntil: { $exists: false } }, { pendingUntil: { $lte: now } }],
        },
        { $set: { pendingUntil: new Date(now.getTime() + PENDING_MS) } },
        { upsert: true },
      );
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return pending();
      throw err;
    }

    const brand = auth.brand;
    const job = (async () => {
      try {
        const out = await recommendProducts({
          analysis: scan.result as SkinAnalysis,
          catalog: await loadCatalogItems(brand._id),
          platform: brand.platform,
          market: brand.market,
          catalogVersion,
          rules: kb.rules,
        });
        if (out.warnings.length) console.info(`[recs ${id}] ${out.warnings.join("; ")}`);
        await Recommendation.updateOne(key, {
          $set: { result: out.result, model: out.model, promptVersion: out.promptVersion },
          $unset: { pendingUntil: 1 },
        });
        return out.result;
      } catch (err) {
        // Release the claim so the next poll retries instead of waiting for PENDING_MS.
        await Recommendation.updateOne(key, { $unset: { pendingUntil: 1 } }).catch(() => {});
        throw err;
      }
    })();
    after(() => job.catch((err) => console.error(`[recs ${id}] failed`, err)));

    const result = await Promise.race([job, sleep(WAIT_MS)]);
    if (result) return json({ recommendations: result, cached: false }, {}, cors);
    return pending();
  } catch (err) {
    return errorResponse(err, cors);
  }
}
