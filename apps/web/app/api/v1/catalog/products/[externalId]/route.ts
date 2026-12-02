import { deleteCatalogProduct, Product } from "@repo/db";
import { authenticateSecret, errorResponse, HttpError, json } from "@/lib/http";

export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/v1/catalog/products/[externalId]">,
) {
  try {
    const auth = await authenticateSecret(request);
    const { externalId } = await ctx.params;
    if (!(await deleteCatalogProduct(auth.brand._id, decodeURIComponent(externalId)))) {
      throw new HttpError(404, "not_found", "Product not found.");
    }
    return json({ deleted: true });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/v1/catalog/products/[externalId]">,
) {
  try {
    const auth = await authenticateSecret(request);
    const { externalId } = await ctx.params;
    const product = await Product.findOne({
      brandId: auth.brand._id,
      externalId: decodeURIComponent(externalId),
    })
      .select("-raw")
      .lean();
    if (!product) throw new HttpError(404, "not_found", "Product not found.");
    return json({ product });
  } catch (err) {
    return errorResponse(err);
  }
}
