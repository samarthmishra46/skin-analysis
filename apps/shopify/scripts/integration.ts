/**
 * Local integration test of the Shopify app WITHOUT a real store: starts the built app with a
 * test API secret, then sends app-proxy requests and webhooks signed exactly like Shopify does.
 * Needs the core dev server (pnpm dev) and MongoDB.
 *   pnpm --filter @repo/shopify build && pnpm --filter @repo/shopify integration
 */
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import path from "node:path";
import { CatalogProductInputSchema } from "@repo/core";
import { canonicalLandmarksFor, DEMO_CATALOG } from "@repo/core/testing";
import {
  Brand,
  connectDb,
  ConversionEvent,
  disconnectDb,
  Product,
  productsNeedingEnrichment,
  saveProductTags,
  upsertCatalog,
} from "@repo/db";
import { heuristicEnrichment } from "@repo/ai";
import { config } from "dotenv";
import sharp from "sharp";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });
const SECRET = "integration-test-secret";
const PORT = 3111;
const APP = `http://localhost:${PORT}`;
const SHOP = "integration-test.myshopify.com";
const CORE = process.env.CORE_API_URL ?? "http://localhost:3000";
const ok = (m: string) => console.log(`✓ ${m}`);
const fail = (m: string): never => {
  console.error(`✗ ${m}`);
  process.exit(1);
};

// ---------------------------------------------------------------- signing helpers
function proxyUrl(subpath: string, extra: Record<string, string> = {}) {
  const params: Record<string, string> = {
    shop: SHOP,
    logged_in_customer_id: "",
    path_prefix: "/apps/skinscan",
    timestamp: String(Math.floor(Date.now() / 1000)),
    ...extra,
  };
  const message = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("");
  const signature = createHmac("sha256", SECRET).update(message).digest("hex");
  return `${APP}/proxy/${subpath}?${new URLSearchParams({ ...params, signature })}`;
}
async function webhook(uri: string, topic: string, payload: unknown) {
  const body = JSON.stringify(payload);
  return fetch(`${APP}${uri}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-shopify-topic": topic,
      "x-shopify-shop-domain": SHOP,
      "x-shopify-hmac-sha256": createHmac("sha256", SECRET).update(body).digest("base64"),
      "x-shopify-webhook-id": randomUUID(),
      "x-shopify-event-id": randomUUID(),
      "x-shopify-api-version": "2026-10",
      "x-shopify-triggered-at": new Date().toISOString(),
    },
    body,
  });
}

// ---------------------------------------------------------------- start the app
const server = spawn("pnpm", ["exec", "react-router-serve", "./build/server/index.js"], {
  cwd: path.resolve(import.meta.dirname, ".."),
  env: {
    ...process.env,
    PORT: String(PORT),
    SHOPIFY_API_KEY: "integration-key",
    SHOPIFY_API_SECRET: SECRET,
    SHOPIFY_APP_URL: APP,
    SCOPES: "read_products",
    NODE_ENV: "production",
  },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true, // own process group, so the whole tree (pnpm → node) can be stopped
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));
const stop = () => {
  try {
    if (server.pid) process.kill(-server.pid, "SIGTERM");
  } catch {
    /* already gone */
  }
};
process.on("exit", stop);

try {
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(APP).then(
        () => true,
        () => false,
      )
    )
      break;
    await new Promise((r) => setTimeout(r, 500));
  }

  // 1. Install the shop in the core (as afterAuth would) and give it a tagged catalog.
  const install = await fetch(`${CORE}/api/internal/shopify/install`, {
    method: "POST",
    headers: {
      "x-internal-secret": process.env.INTERNAL_API_SECRET!,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      shop: SHOP,
      name: "Integration Test Shop",
      currency: "INR",
      market: "IN",
    }),
  });
  if (!install.ok) fail(`install ${install.status} ${await install.text()}`);
  await connectDb();
  const brand = (await Brand.findOne({ shopDomain: SHOP }))!;
  await upsertCatalog(
    brand._id,
    DEMO_CATALOG.map((p) =>
      CatalogProductInputSchema.parse({
        ...p,
        variants: (p.variants ?? []).map((v, i) => ({
          ...v,
          externalId: `gid://shopify/ProductVariant/${9000 + i}${String(p.externalId).replace(/\D/g, "")}`,
        })),
      }),
    ),
  );
  for (const p of await productsNeedingEnrichment({ brandId: brand._id }, 100)) {
    await saveProductTags(
      p._id,
      heuristicEnrichment({
        title: p.title,
        description: p.description,
        productType: p.productType,
        ingredients: (p.raw as { ingredients?: string }).ingredients,
      }),
      { contentHash: p.contentHash, source: "AI", enrichedBy: "heuristic" },
    );
  }
  ok(`shop installed with ${await Product.countDocuments({ brandId: brand._id })} products`);

  // 2. App proxy: bad signature rejected, unknown paths 404.
  const bad = await fetch(
    proxyUrl("api/v1/consents").replace(/signature=[a-f0-9]+/, "signature=deadbeef"),
    { method: "POST" },
  );
  if (bad.status < 400) fail(`bad signature accepted (${bad.status})`);
  const unknown = await fetch(proxyUrl("api/v1/catalog/products"));
  if (unknown.status !== 404) fail(`catalog through proxy should be 404, got ${unknown.status}`);
  ok("proxy rejects bad signatures and non-storefront paths");

  // 3. Full scan flow through the proxy (no key in the "browser").
  const anonId = `proxy${Date.now()}`;
  const consent = await fetch(proxyUrl("api/v1/consents"), {
    method: "POST",
    headers: { "content-type": "application/json", "x-anon-id": anonId },
    body: JSON.stringify({ anonId, ageConfirmed: true, noticeVersion: "it-1" }),
  }).then((r) => r.json() as Promise<{ consentId: string }>);
  if (!consent.consentId) fail(`consent via proxy: ${JSON.stringify(consent)}`);
  const image = await sharp({
    create: {
      width: 900,
      height: 1200,
      channels: 3,
      background: { r: 140 + (Date.now() % 60), g: 100, b: 80 },
    },
  })
    .jpeg()
    .toBuffer();
  const form = new FormData();
  form.set("image", new Blob([new Uint8Array(image)], { type: "image/jpeg" }), "s.jpg");
  form.set(
    "meta",
    JSON.stringify({
      consentId: consent.consentId,
      anonId,
      landmarks: canonicalLandmarksFor(900, 1200).map((p) => ({ ...p, z: 0 })),
      imageWidth: 900,
      imageHeight: 1200,
    }),
  );
  const created = await fetch(proxyUrl("api/v1/scans"), {
    method: "POST",
    headers: { "x-anon-id": anonId },
    body: form,
  }).then((r) => r.json() as Promise<{ scan?: { id: string } }>);
  if (!created.scan) fail(`scan via proxy: ${JSON.stringify(created)}`);
  const scanId = created.scan!.id;
  let status = "PROCESSING";
  for (let i = 0; i < 60 && status === "PROCESSING"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    status = (
      await fetch(proxyUrl(`api/v1/scans/${scanId}`), { headers: { "x-anon-id": anonId } }).then(
        (r) => r.json() as Promise<{ scan: { status: string } }>,
      )
    ).scan.status;
  }
  if (status !== "COMPLETED") fail(`scan status ${status}`);
  ok("consent → scan → polling all work through the app proxy");
  const other = await fetch(proxyUrl(`api/v1/scans/${scanId}`), {
    headers: { "x-anon-id": "someoneelse999" },
  });
  if (other.status !== 404) fail("proxy leaked another shopper's scan");
  ok("storefront scope still enforces per-shopper access");
  type Recs = {
    status?: string;
    recommendations?: { products: { cartId: string; productId: string; priceMinor: number }[] };
  };
  const askRecs = () =>
    fetch(proxyUrl(`api/v1/scans/${scanId}/recommendations`), {
      method: "POST",
      headers: { "x-anon-id": anonId },
    }).then((r) => r.json() as Promise<Recs>);
  // 202 {status:"pending"} passes through the proxy while ranking; poll until ready.
  let recs = await askRecs();
  for (let i = 0; recs.status === "pending" && i < 60; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    recs = await askRecs();
  }
  const products = recs.recommendations?.products ?? [];
  if (products.length < 5 || !products.every((p) => /^\d+$/.test(p.cartId)))
    fail(`recommendations via proxy: ${JSON.stringify(recs).slice(0, 300)}`);
  ok(
    `routine via proxy: ${products.length} products with numeric Shopify variant ids for /cart/add.js`,
  );

  // 4. orders/create webhook → attributed ORDER conversion (idempotent on retry).
  const order = {
    id: 5001,
    admin_graphql_api_id: "gid://shopify/Order/5001",
    currency: "INR",
    line_items: [
      {
        product_id: 777,
        price: "599.00",
        quantity: 1,
        properties: [{ name: "_skinscan_id", value: scanId }],
      },
      { product_id: 778, price: "100.00", quantity: 1, properties: [] },
    ],
  };
  const unsigned = await fetch(`${APP}/webhooks/orders/create`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-shopify-topic": "orders/create",
      "x-shopify-shop-domain": SHOP,
      "x-shopify-hmac-sha256": "bad",
    },
    body: JSON.stringify(order),
  });
  if (unsigned.status < 400) fail("unsigned webhook accepted");
  for (let i = 0; i < 2; i++) {
    const r = await webhook("/webhooks/orders/create", "orders/create", order);
    if (r.status !== 200) fail(`orders/create ${r.status} ${serverLog.slice(-500)}`);
  }
  const conversions = await ConversionEvent.find({ brandId: brand._id, type: "ORDER" }).lean();
  if (conversions.length !== 1 || conversions[0]!.valueMinor !== 59900)
    fail(`order attribution: ${JSON.stringify(conversions)}`);
  ok(
    "orders/create attributes scan-driven revenue once (retries are idempotent); unsigned webhooks rejected",
  );

  // 5. Mandatory compliance webhooks.
  for (const [uri, topic] of [
    ["/webhooks/compliance/customers-data-request", "customers/data_request"],
    ["/webhooks/compliance/customers-redact", "customers/redact"],
  ]) {
    const r = await webhook(uri!, topic!, { shop_domain: SHOP, customer: { id: 1 } });
    if (r.status !== 200) fail(`${topic} ${r.status}`);
  }
  const redact = await webhook("/webhooks/compliance/shop-redact", "shop/redact", {
    shop_domain: SHOP,
    shop_id: 1,
  });
  if (redact.status !== 200) fail(`shop/redact ${redact.status}`);
  if (
    (await Brand.countDocuments({ shopDomain: SHOP })) ||
    (await Product.countDocuments({ brandId: brand._id }))
  )
    fail("shop/redact left data behind");
  ok("customers/data_request, customers/redact and shop/redact handled; shop data deleted");

  console.log("\nShopify integration checks passed.");
} catch (err) {
  console.error("✗", err, "\n--- app log ---\n", serverLog.slice(-2000));
  process.exitCode = 1;
} finally {
  await disconnectDb().catch(() => {});
  stop();
  setTimeout(() => process.exit(), 500).unref();
}
