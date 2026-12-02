import { Brand, connectDb, deleteBrandData } from "@repo/db";
import { errorResponse, HttpError, internalSecretValid, json } from "@/lib/http";
import { purgeScanImages } from "@/lib/scans";

/** shop/redact (mandatory GDPR webhook): delete everything we hold for the shop. */
export async function POST(request: Request) {
  try {
    if (!internalSecretValid(request.headers.get("x-internal-secret")))
      throw new HttpError(401, "invalid_internal_secret", "Invalid internal credentials.");
    await connectDb();
    const shop = request.headers.get("x-shop-domain")?.toLowerCase();
    const brand = await Brand.findOne({ shopDomain: shop }).select("_id").lean();
    if (brand) {
      await purgeScanImages({ brandId: brand._id });
      await deleteBrandData(brand._id);
    }
    return json({ ok: true, deleted: Boolean(brand) });
  } catch (err) {
    return errorResponse(err);
  }
}
