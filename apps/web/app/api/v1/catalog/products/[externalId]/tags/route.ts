import { ProductEnrichmentSchema } from "@repo/core";
import { Product, saveProductTags } from "@repo/db";
import { authenticateSecret, errorResponse, HttpError, json } from "@/lib/http";

/** Brand edits AI tags (tag review). Edited tags are never overwritten by re-enrichment. */
export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/v1/catalog/products/[externalId]/tags">,
) {
  try {
    const auth = await authenticateSecret(request);
    const { externalId } = await ctx.params;
    const body = ProductEnrichmentSchema.safeParse(await request.json().catch(() => null));
    if (!body.success)
      throw new HttpError(
        400,
        "invalid_request",
        body.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      );
    const product = await Product.findOne({
      brandId: auth.brand._id,
      externalId: decodeURIComponent(externalId),
    })
      .select("_id contentHash")
      .lean();
    if (!product) throw new HttpError(404, "not_found", "Product not found.");
    await saveProductTags(product._id, body.data, {
      contentHash: product.contentHash,
      source: "EDITED",
      enrichedBy: "brand",
    });
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
