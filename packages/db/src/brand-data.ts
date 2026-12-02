import type { Types } from "mongoose";
import {
  ApiKey,
  Brand,
  Consent,
  ConversionEvent,
  Product,
  Recommendation,
  Scan,
  UsageRecord,
} from "./models";

/** Permanently delete a brand and everything derived from it (Shopify shop/redact, account deletion). */
export async function deleteBrandData(brandId: Types.ObjectId | string): Promise<void> {
  const scanIds = (await Scan.find({ brandId }).select("_id").lean()).map((s) => s._id);
  await Promise.all([
    Recommendation.deleteMany({ scanId: { $in: scanIds } }),
    ConversionEvent.deleteMany({ brandId }),
    Scan.deleteMany({ brandId }),
    Consent.deleteMany({ brandId }),
    Product.deleteMany({ brandId }),
    UsageRecord.deleteMany({ brandId }),
    ApiKey.deleteMany({ brandId }),
  ]);
  await Brand.deleteOne({ _id: brandId });
}

/** URL-safe unique slug from a name or shop domain. */
export async function uniqueBrandSlug(base: string): Promise<string> {
  const root =
    base
      .toLowerCase()
      .replace(/\.myshopify\.com$/, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 40) || "brand";
  let slug = root;
  for (let i = 2; await Brand.exists({ slug }); i++) slug = `${root}-${i}`;
  return slug;
}
