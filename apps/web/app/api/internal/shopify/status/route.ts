import { Product, Scan, UsageRecord } from "@repo/db";
import { authenticateInternal, errorResponse, json } from "@/lib/http";
import { currentPeriod } from "@/lib/scans";

/** Onboarding/status numbers for the embedded admin. */
export async function GET(request: Request) {
  try {
    const { brand } = await authenticateInternal(request);
    const [products, tagged, edited, scans, usage] = await Promise.all([
      Product.countDocuments({ brandId: brand._id }),
      Product.countDocuments({ brandId: brand._id, aiTags: { $exists: true } }),
      Product.countDocuments({ brandId: brand._id, "aiTags.source": "EDITED" }),
      Scan.countDocuments({ brandId: brand._id, status: "COMPLETED" }),
      UsageRecord.findOne({ brandId: brand._id, period: currentPeriod() }).lean(),
    ]);
    return json({
      brand: {
        id: String(brand._id),
        name: brand.name,
        slug: brand.slug,
        plan: brand.plan,
        scanQuota: brand.scanQuota,
        market: brand.market,
      },
      products,
      tagged,
      edited,
      scans,
      scansThisMonth: usage?.scans ?? 0,
      catalogVersion: brand.catalogVersion,
      hostedUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin}/s/${brand.slug}`,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
