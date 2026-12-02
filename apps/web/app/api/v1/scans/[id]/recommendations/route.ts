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

/** Ranked routine from the brand's catalog. Cached per (scan, catalogVersion). */
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/scans/[id]/recommendations">,
) {
  let cors: Record<string, string> = {};
  try {
    const { id } = await ctx.params;
    const auth = await authenticate(request);
    cors = corsHeaders(request, auth);
    await enforceRateLimit(`recs:${hashIp(clientIp(request))}`, 120, 3600);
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
    const cached = await Recommendation.findOne({ scanId: scan._id, catalogVersion }).lean();
    if (cached) return json({ recommendations: cached.result, cached: true }, {}, cors);

    const out = await recommendProducts({
      analysis: scan.result as SkinAnalysis,
      catalog: await loadCatalogItems(auth.brand._id),
      platform: auth.brand.platform,
      market: auth.brand.market,
      catalogVersion,
      rules: kb.rules,
    });
    if (out.warnings.length) console.info(`[recs ${id}] ${out.warnings.join("; ")}`);
    await Recommendation.updateOne(
      { scanId: scan._id, catalogVersion },
      { $setOnInsert: { result: out.result, model: out.model, promptVersion: out.promptVersion } },
      { upsert: true },
    );
    return json({ recommendations: out.result, cached: false }, {}, cors);
  } catch (err) {
    return errorResponse(err, cors);
  }
}
