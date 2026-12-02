import { ApiKey, Brand, connectDb, createApiKey, uniqueBrandSlug } from "@repo/db";
import { z } from "zod";
import { errorResponse, HttpError, internalSecretValid, json } from "@/lib/http";

const Body = z.object({
  shop: z.string().regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/),
  name: z.string().min(1).max(200),
  currency: z.string().length(3).optional(),
  market: z.string().length(2).optional(),
});

/** Called by the Shopify app after OAuth: create or re-activate the brand for this shop. */
export async function POST(request: Request) {
  try {
    if (!internalSecretValid(request.headers.get("x-internal-secret")))
      throw new HttpError(401, "invalid_internal_secret", "Invalid internal credentials.");
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new HttpError(400, "invalid_request", "Invalid install payload.");
    await connectDb();
    const { shop, name, currency, market } = body.data;
    let brand = await Brand.findOne({ shopDomain: shop });
    if (brand) {
      brand.active = true;
      brand.uninstalledAt = undefined;
      brand.name = name;
      if (market) brand.market = market.toUpperCase();
      await brand.save();
    } else {
      brand = await Brand.create({
        name,
        slug: await uniqueBrandSlug(shop),
        platform: "SHOPIFY",
        shopDomain: shop,
        market: (market ?? "IN").toUpperCase(),
        widgetConfig: {
          accentColor: "#7c3aed",
          showSkinAge: false,
          tiers: ["core", "supporting", "optional"],
          currency,
        },
      });
    }
    // Publishable key for the hosted preview page only (storefront traffic uses the app proxy).
    if (
      !(await ApiKey.exists({
        brandId: brand._id,
        type: "PUBLISHABLE",
        revokedAt: { $exists: false },
      }))
    ) {
      await createApiKey(brand._id, "PUBLISHABLE", {
        allowedOrigins: process.env.NEXT_PUBLIC_APP_URL ? [process.env.NEXT_PUBLIC_APP_URL] : [],
        label: "Hosted page",
      });
    }
    return json({ brandId: String(brand._id), slug: brand.slug });
  } catch (err) {
    return errorResponse(err);
  }
}
