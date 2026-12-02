import { Brand, connectDb } from "@repo/db";
import { errorResponse, HttpError, internalSecretValid, json } from "@/lib/http";

/** Active Shopify shops (nightly reconciliation in the Shopify app). */
export async function GET(request: Request) {
  try {
    if (!internalSecretValid(request.headers.get("x-internal-secret")))
      throw new HttpError(401, "invalid_internal_secret", "Invalid internal credentials.");
    await connectDb();
    const shops = await Brand.find({ platform: "SHOPIFY", active: { $ne: false } })
      .select("shopDomain")
      .lean();
    return json({ shops: shops.map((s) => s.shopDomain).filter(Boolean) });
  } catch (err) {
    return errorResponse(err);
  }
}
