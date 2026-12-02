/**
 * Dev seed: demo brand, keys for localhost, and a 40-product demo catalog with tags.
 *   pnpm db:seed
 */
import path from "node:path";
import { CatalogProductInputSchema } from "@repo/core";
import { DEMO_CATALOG } from "@repo/core/testing";
import { config } from "dotenv";
import {
  ApiKey,
  Brand,
  connectDb,
  createApiKey,
  disconnectDb,
  hashPassword,
  Product,
  productsNeedingEnrichment,
  saveProductTags,
  upsertCatalog,
  User,
} from "../index";

import { DEMO_USER } from "./demo-user";

config({ path: path.resolve(import.meta.dirname, "../../../../.env"), quiet: true });

await connectDb();
const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

const brand = await Brand.findOneAndUpdate(
  { slug: "demo" },
  {
    $setOnInsert: {
      name: "Demo Skincare",
      slug: "demo",
      platform: "API",
      market: "IN",
      plan: "starter",
      scanQuota: 1000,
      widgetConfig: {
        accentColor: "#7c3aed",
        showSkinAge: true,
        tiers: ["core", "supporting", "optional"],
      },
    },
  },
  { upsert: true, returnDocument: "after" },
);

// Keep plan and quota consistent for brands seeded before plans existed.
if (brand.plan === "free" && brand.scanQuota === 1000) {
  brand.plan = "starter";
  await brand.save();
}

let pk = await ApiKey.findOne({
  brandId: brand._id,
  type: "PUBLISHABLE",
  revokedAt: { $exists: false },
});
if (!pk)
  pk = (
    await createApiKey(brand._id, "PUBLISHABLE", { allowedOrigins: [appUrl], label: "Local dev" })
  ).doc;

let secretMsg = "(existing secret key kept; create a new one from the dashboard)";
if (!(await ApiKey.exists({ brandId: brand._id, type: "SECRET", revokedAt: { $exists: false } }))) {
  const sk = await createApiKey(brand._id, "SECRET", { label: "Local dev" });
  secretMsg = `${sk.raw}  (shown once)`;
}

// Demo catalog with placeholder product images served by apps/web.
const products = DEMO_CATALOG.map((raw) =>
  CatalogProductInputSchema.parse({
    ...raw,
    imageUrl: `${appUrl}/demo/products/${String(raw.productType).toLowerCase().replace(/\s+/g, "-")}.svg`,
  }),
);
const result = await upsertCatalog(brand._id, products);

// Tag products. Uses the AI enrichment when a real key is configured, else heuristics.
const { enrichProduct } = await import("@repo/ai");
const pending = await productsNeedingEnrichment({ brandId: brand._id }, 100);
let viaModel = 0;
for (const p of pending) {
  const r = await enrichProduct({
    title: p.title,
    description: p.description,
    productType: p.productType,
    tags: p.tags,
    ingredients: (p.raw as { ingredients?: string } | undefined)?.ingredients ?? null,
  });
  if (r.source === "model") viaModel++;
  await saveProductTags(p._id, r.tags, {
    contentHash: p.contentHash,
    source: "AI",
    enrichedBy: r.model,
  });
}

if (process.env.NODE_ENV !== "production") {
  await User.updateOne(
    { email: DEMO_USER.email },
    {
      $setOnInsert: {
        name: "Demo Owner",
        passwordHash: await hashPassword(DEMO_USER.password),
        isPlatformAdmin: true,
      },
      $addToSet: { memberships: { brandId: brand._id, role: "owner" } },
    },
    { upsert: true },
  );
}

console.log(`Brand:            ${brand.name} (slug: ${brand.slug}, id: ${brand._id})`);
console.log(`Publishable key:  ${pk.token}`);
console.log(`Secret key:       ${secretMsg}`);
console.log(
  `Catalog:          ${await Product.countDocuments({ brandId: brand._id })} products (${result.created} new, ${result.updated} updated); tagged ${pending.length} (${viaModel} via AI, ${pending.length - viaModel} heuristic)`,
);
console.log(`Hosted page:      ${appUrl}/s/${brand.slug}`);
console.log(`Dashboard:        ${appUrl}/login (dev login: packages/db/src/scripts/demo-user.ts)`);
await disconnectDb();
