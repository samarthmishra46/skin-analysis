/* eslint-disable @typescript-eslint/no-explicit-any -- loose JSON handling in a dev script */
/**
 * End-to-end smoke test against a running server (mock mode works without an API key):
 *   pnpm --filter @repo/web smoke [baseUrl] [publishableKey]
 * Defaults: http://localhost:3000 and the seeded demo brand's key.
 */
import path from "node:path";
import { canonicalLandmarksFor } from "@repo/core/testing";
import { ApiKey, Brand, connectDb, createApiKey, disconnectDb } from "@repo/db";
import { config } from "dotenv";
import sharp from "sharp";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

const base = process.argv[2] ?? "http://localhost:3000";
let key = process.argv[3];
if (!key) {
  await connectDb();
  const brand = await Brand.findOne({ slug: "demo" }).lean();
  key =
    (await ApiKey.findOne({ brandId: brand?._id, type: "PUBLISHABLE" }).lean())?.token ?? undefined;
  await disconnectDb();
}
if (!key) throw new Error("No publishable key: run `pnpm db:seed` or pass one.");

const origin = new URL(base).origin;
const headers = { "x-skinscan-key": key, origin };
const anonId = `smoke${Date.now()}`;
const fail = (msg: string): never => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};
const ok = (msg: string) => console.log(`✓ ${msg}`);

async function call(pathname: string, init: RequestInit = {}) {
  const res = await fetch(`${base}${pathname}`, {
    ...init,
    headers: { ...headers, ...(init.headers ?? {}) },
  });
  return { res, body: (await res.json().catch(() => ({}))) as Record<string, any> };
}

// 1. Auth is enforced.
{
  const res = await fetch(`${base}/api/v1/consents`, { method: "POST", headers: { origin } });
  if (res.status !== 401) fail(`expected 401 without key, got ${res.status}`);
  ok("rejects requests without a key");
  const bad = await fetch(`${base}/api/v1/consents`, {
    method: "POST",
    headers: {
      "x-skinscan-key": key,
      origin: "https://evil.example",
      "content-type": "application/json",
    },
    body: "{}",
  });
  if (bad.status !== 403) fail(`expected 403 from a foreign origin, got ${bad.status}`);
  ok("rejects publishable keys from other origins");
}

// 2. Consent.
const { res: cRes, body: consent } = await call("/api/v1/consents", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ anonId, ageConfirmed: true, noticeVersion: "smoke-1" }),
});
if (cRes.status !== 201) fail(`consent ${cRes.status} ${JSON.stringify(consent)}`);
ok(`consent ${consent.consentId}`);

// 3. Scan with a synthetic image + canonical landmarks (unique image so the cache is bypassed).
const width = 900;
const height = 1200;
const image = await sharp({
  create: { width, height, channels: 3, background: { r: 150 + (Date.now() % 50), g: 110, b: 85 } },
})
  .jpeg()
  .toBuffer();
const landmarks = canonicalLandmarksFor(width, height).map((p) => ({ ...p, z: 0 }));
const form = () => {
  const f = new FormData();
  f.set("image", new Blob([new Uint8Array(image)], { type: "image/jpeg" }), "smoke.jpg");
  f.set(
    "meta",
    JSON.stringify({
      consentId: consent.consentId,
      anonId,
      landmarks,
      imageWidth: width,
      imageHeight: height,
    }),
  );
  return f;
};
const t0 = Date.now();
const { res: sRes, body: created } = await call("/api/v1/scans", { method: "POST", body: form() });
if (sRes.status !== 202) fail(`scan create ${sRes.status} ${JSON.stringify(created)}`);
const scanId = created.scan.id as string;
ok(`scan ${scanId} accepted`);

// 4. SSE until result.
const sse = await fetch(`${base}/api/v1/scans/${scanId}/events?key=${key}&anonId=${anonId}`, {
  headers: { origin },
});
if (!sse.ok || !sse.body) fail(`SSE ${sse.status}`);
const reader = sse.body!.pipeThrough(new TextDecoderStream()).getReader();
let buf = "";
const stages: string[] = [];
let final: any = null;
while (!final) {
  const { value, done } = await reader.read();
  if (done) break;
  buf += value;
  let i;
  while ((i = buf.indexOf("\n\n")) >= 0) {
    const chunk = buf.slice(0, i);
    buf = buf.slice(i + 2);
    const event = /^event: (.+)$/m.exec(chunk)?.[1];
    const data = /^data: (.+)$/m.exec(chunk)?.[1];
    if (event === "progress") stages.push(JSON.parse(data!).stage);
    if (event === "result" || event === "failed" || event === "timeout")
      final = { event, data: data ? JSON.parse(data) : null };
  }
}
if (final?.event !== "result")
  fail(`scan ended with ${final?.event}: ${JSON.stringify(final?.data)}`);
ok(`SSE stages: ${stages.join(" → ")}`);
const scan = final.data.scan;
ok(
  `result in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${scan.result.concerns.length} concerns, overall ${scan.result.profile.overallScore}${scan.demo ? " (demo)" : ""}`,
);
for (const leaked of ["model", "promptVersion", "costUsd", "landmarks"]) {
  if (leaked in scan) fail(`public scan leaks ${leaked}`);
}
ok("public scan hides model, prompt version, cost and landmarks");

// 5. GET requires the same anonId.
if (
  (await call(`/api/v1/scans/${scanId}`, { headers: { "x-anon-id": anonId } })).res.status !== 200
)
  fail("GET own scan");
if (
  (await call(`/api/v1/scans/${scanId}`, { headers: { "x-anon-id": "someoneelse123" } })).res
    .status !== 404
)
  fail("GET other anon");
ok("scans are only readable by the same shopper");

// 6. Same image again → cached copy, instantly.
const { body: again } = await call("/api/v1/scans", { method: "POST", body: form() });
if (!again.cached || again.scan.status !== "COMPLETED")
  fail(`expected cached result, got ${JSON.stringify(again).slice(0, 200)}`);
ok("resubmitting the same image returns the cached result");

// 7. Recommendations: tiered routine from the demo catalog, cached on the second call.
{
  // 202 {status:"pending"} while ranking (live models); poll until ready.
  let { res, body } = await call(`/api/v1/scans/${scanId}/recommendations`, {
    method: "POST",
    headers: { "x-anon-id": anonId },
  });
  for (let i = 0; res.status === 202 && i < 60; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    ({ res, body } = await call(`/api/v1/scans/${scanId}/recommendations`, {
      method: "POST",
      headers: { "x-anon-id": anonId },
    }));
  }
  if (res.status !== 200) fail(`recommendations ${res.status} ${JSON.stringify(body)}`);
  const products = body.recommendations.products as {
    tier: string;
    productId: string;
    step: string;
    cartId: string;
  }[];
  const core = products.filter((p) => p.tier === "core").length;
  if (products.length < 5 || products.length > 8 || core !== 3)
    fail(`unexpected routine shape: ${products.length} products, ${core} core`);
  if (products.some((p) => !p.cartId)) fail("product without cartId");
  ok(
    `routine: ${products.length} products (${core} core) · steps ${products.map((p) => p.step).join(", ")}`,
  );
  const again = await call(`/api/v1/scans/${scanId}/recommendations`, {
    method: "POST",
    headers: { "x-anon-id": anonId },
  });
  if (!again.body.cached) fail("recommendations not cached");
  ok("recommendations are cached per catalog version");
  const conv = await call(`/api/v1/scans/${scanId}/events/conversion`, {
    method: "POST",
    headers: { "x-anon-id": anonId, "content-type": "application/json" },
    body: JSON.stringify({
      type: "ADD_TO_CART",
      productIds: [products[0]!.productId],
      valueMinor: 59900,
    }),
  });
  if (conv.res.status !== 201) fail(`conversion ${conv.res.status}`);
  ok("add-to-cart conversion recorded");
}

// 8. Catalog API needs a secret key; a temporary one is created and revoked.
{
  await connectDb();
  const brand = await Brand.findOne({ slug: "demo" });
  const { doc, raw } = await createApiKey(brand!._id, "SECRET", { label: "smoke (temporary)" });
  try {
    const denied = await call("/api/v1/catalog/products", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (denied.res.status !== 403)
      fail(`publishable key on catalog API should be 403, got ${denied.res.status}`);
    const sk = { "x-skinscan-key": raw, "content-type": "application/json" };
    const put = await fetch(`${base}/api/v1/catalog/products`, {
      method: "PUT",
      headers: sk,
      body: JSON.stringify({
        products: [
          {
            externalId: "smoke-1",
            title: "Smoke Test Niacinamide Serum",
            price: 1,
            inStock: false,
          },
        ],
      }),
    }).then((r) => r.json() as Promise<any>);
    if (put.created + put.updated + put.unchanged !== 1)
      fail(`catalog upsert ${JSON.stringify(put)}`);
    const csv = await fetch(`${base}/api/v1/catalog/import`, {
      method: "POST",
      headers: { "x-skinscan-key": raw, "content-type": "text/csv" },
      body: "id,title,price,in_stock\nsmoke-2,Smoke Test Cleanser,1,no\n",
    }).then((r) => r.json() as Promise<any>);
    if (csv.imported !== 1) fail(`csv import ${JSON.stringify(csv)}`);
    for (const id of ["smoke-1", "smoke-2"]) {
      const del = await fetch(`${base}/api/v1/catalog/products/${id}`, {
        method: "DELETE",
        headers: sk,
      });
      if (!del.ok) fail(`delete ${id} ${del.status}`);
    }
    ok("catalog API: secret key required, batch upsert, CSV import, delete");
  } finally {
    await ApiKey.updateOne({ _id: doc._id }, { $set: { revokedAt: new Date() } });
    await disconnectDb();
  }
}

// 9. Deletion (skipped with SMOKE_KEEP=1 so the scan can be inspected).
if (process.env.SMOKE_KEEP === "1") {
  ok(`kept scan ${scanId} (SMOKE_KEEP=1)`);
} else {
  const del = await call(`/api/v1/scans/${scanId}`, {
    method: "DELETE",
    headers: { "x-anon-id": anonId },
  });
  if (!del.body.deleted) fail("delete");
  if (
    (await call(`/api/v1/scans/${scanId}`, { headers: { "x-anon-id": anonId } })).res.status !== 404
  )
    fail("deleted scan still readable");
  ok("scan deletion works");
}
console.log("\nAll smoke checks passed.");
