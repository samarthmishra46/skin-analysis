import { ApiKey, Brand, connectDb } from "@repo/db";

export const devPagesEnabled = () =>
  process.env.NODE_ENV !== "production" || process.env.ENABLE_DEV_PAGES === "1";

/** Publishable key of the seeded demo brand (`pnpm db:seed`). Dev pages only. */
export async function demoPublishableKey(): Promise<string | null> {
  await connectDb();
  const brand = await Brand.findOne({ slug: "demo" }).lean();
  if (!brand) return null;
  const key = await ApiKey.findOne({
    brandId: brand._id,
    type: "PUBLISHABLE",
    revokedAt: { $exists: false },
  }).lean();
  return key?.token ?? null;
}
