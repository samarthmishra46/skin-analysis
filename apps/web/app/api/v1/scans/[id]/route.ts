import { ConversionEvent, isValidObjectId, Recommendation, Scan } from "@repo/db";
import {
  ANON_ID_RE,
  authenticate,
  corsHeaders,
  errorResponse,
  HttpError,
  json,
  preflight,
} from "@/lib/http";
import { toPublicScan } from "@/lib/scans";
import { deleteRetainedImage } from "@/lib/storage";

export const OPTIONS = preflight;

/**
 * Publishable keys may only read/delete scans of the same brand AND the same anonymous shopper
 * (`x-anon-id` header or `?anonId=`). Secret keys can access any scan of their brand.
 */
async function findScan(request: Request, id: string) {
  const auth = await authenticate(request);
  if (!isValidObjectId(id)) throw new HttpError(404, "not_found", "Scan not found.");
  const filter: Record<string, unknown> = { _id: id, brandId: auth.brand._id };
  if (auth.kind === "PUBLISHABLE") {
    const anonId =
      request.headers.get("x-anon-id") ?? new URL(request.url).searchParams.get("anonId");
    if (!anonId || !ANON_ID_RE.test(anonId))
      throw new HttpError(404, "not_found", "Scan not found.");
    filter.anonId = anonId;
  }
  return { auth, filter };
}

export async function GET(request: Request, ctx: RouteContext<"/api/v1/scans/[id]">) {
  let cors: Record<string, string> = {};
  try {
    const { id } = await ctx.params;
    const { auth, filter } = await findScan(request, id);
    cors = corsHeaders(request, auth);
    const scan = await Scan.findOne(filter).lean();
    if (!scan) throw new HttpError(404, "not_found", "Scan not found.");
    return json({ scan: toPublicScan(scan) }, {}, cors);
  } catch (err) {
    return errorResponse(err, cors);
  }
}

/** Data deletion by scan id (DPDP): removes the scan and everything derived from it. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/scans/[id]">) {
  let cors: Record<string, string> = {};
  try {
    const { id } = await ctx.params;
    const { auth, filter } = await findScan(request, id);
    cors = corsHeaders(request, auth);
    const scan = await Scan.findOneAndDelete(filter).lean();
    if (!scan) throw new HttpError(404, "not_found", "Scan not found.");
    await Promise.all([
      Recommendation.deleteMany({ scanId: scan._id }),
      ConversionEvent.deleteMany({ scanId: scan._id }),
      scan.imageKey ? deleteRetainedImage(scan.imageKey).catch(() => {}) : null,
    ]);
    return json({ deleted: true }, {}, cors);
  } catch (err) {
    return errorResponse(err, cors);
  }
}
