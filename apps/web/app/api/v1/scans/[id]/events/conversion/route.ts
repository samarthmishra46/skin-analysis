import { ConversionEvent, isValidObjectId, Scan } from "@repo/db";
import { z } from "zod";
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

const Body = z.object({
  type: z.literal("ADD_TO_CART"),
  productIds: z.array(z.string().max(64)).min(1).max(20),
  valueMinor: z.number().int().nonnegative().max(1e9).optional(),
});

/** Widget add-to-cart attribution (orders come from Shopify webhooks / brand APIs). */
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/scans/[id]/events/conversion">,
) {
  let cors: Record<string, string> = {};
  try {
    const { id } = await ctx.params;
    const auth = await authenticate(request);
    cors = corsHeaders(request, auth);
    await enforceRateLimit(`conv:${hashIp(clientIp(request))}`, 240, 3600);
    const anonId = request.headers.get("x-anon-id");
    if (
      !isValidObjectId(id) ||
      (auth.kind === "PUBLISHABLE" && (!anonId || !ANON_ID_RE.test(anonId)))
    ) {
      throw new HttpError(404, "not_found", "Scan not found.");
    }
    const scan = await Scan.findOne({
      _id: id,
      brandId: auth.brand._id,
      ...(auth.kind === "PUBLISHABLE" ? { anonId } : {}),
    })
      .select("_id")
      .lean();
    if (!scan) throw new HttpError(404, "not_found", "Scan not found.");
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new HttpError(400, "invalid_request", "Invalid event.");
    await ConversionEvent.create({
      scanId: scan._id,
      brandId: auth.brand._id,
      currency: undefined,
      ...body.data,
    });
    return json({ ok: true }, { status: 201 }, cors);
  } catch (err) {
    return errorResponse(err, cors);
  }
}
