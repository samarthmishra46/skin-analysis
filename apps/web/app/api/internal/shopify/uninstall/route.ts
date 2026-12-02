import { authenticateInternal, errorResponse, json } from "@/lib/http";
import { Brand, connectDb } from "@repo/db";

/** app/uninstalled: deactivate (data is deleted on shop/redact, 48 h later per Shopify). */
export async function POST(request: Request) {
  try {
    await connectDb();
    const shop = request.headers.get("x-shop-domain")?.toLowerCase();
    // authenticateInternal rejects inactive brands; uninstall must be idempotent, so check the secret only.
    await authenticateInternal(request).catch((e: { code?: string }) => {
      if (e.code !== "brand_inactive") throw e;
    });
    await Brand.updateOne(
      { shopDomain: shop },
      { $set: { active: false, uninstalledAt: new Date() } },
    );
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
