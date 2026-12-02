import { CatalogBatchSchema } from "@repo/core";
import { Product, upsertCatalog } from "@repo/db";
import { after } from "next/server";
import { enrichProducts } from "@/lib/catalog";
import { authenticateSecret, enforceRateLimit, errorResponse, HttpError, json } from "@/lib/http";

export const maxDuration = 300;

/** Batch upsert (≤ 500 products). Enrichment runs in the background for new/changed products. */
export async function PUT(request: Request) {
  try {
    const auth = await authenticateSecret(request);
    await enforceRateLimit(`catalog:${auth.brand._id}`, 240, 3600);
    const body = CatalogBatchSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      throw new HttpError(
        400,
        "invalid_request",
        body.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      );
    }
    const result = await upsertCatalog(auth.brand._id, body.data.products);
    if (result.toEnrich.length)
      after(() =>
        enrichProducts({ ids: result.toEnrich }).then((r) => console.info("[enrich]", r)),
      );
    return json({ ...result, toEnrich: result.toEnrich.length });
  } catch (err) {
    return errorResponse(err);
  }
}

/** List products with their tags (paginated: ?page=1&limit=50). */
export async function GET(request: Request) {
  try {
    const auth = await authenticateSecret(request);
    const url = new URL(request.url);
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50)));
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const [items, total] = await Promise.all([
      Product.find({ brandId: auth.brand._id })
        .sort({ title: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select("-raw")
        .lean(),
      Product.countDocuments({ brandId: auth.brand._id }),
    ]);
    return json({ products: items, page, limit, total });
  } catch (err) {
    return errorResponse(err);
  }
}
