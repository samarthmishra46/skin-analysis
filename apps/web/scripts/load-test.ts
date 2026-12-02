/**
 * Load test (plan Phase 7): N concurrent shoppers each doing consent → scan → progress → result.
 *   pnpm --filter @repo/web load-test [baseUrl] [concurrency=50]
 * Runs against mock mode by default (no AI cost). Each virtual shopper uses its own IP
 * (X-Forwarded-For, honoured when TRUST_PROXY=1) and a unique image, so caches and per-IP limits
 * behave like real traffic. Scans are deleted afterwards.
 */
import path from "node:path";
import { canonicalLandmarksFor } from "@repo/core/testing";
import { ApiKey, Brand, connectDb, disconnectDb, Scan, UsageRecord } from "@repo/db";
import { config } from "dotenv";
import sharp from "sharp";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });
const base = process.argv[2] ?? "http://localhost:3000";
const concurrency = Number(process.argv[3] ?? 50);

await connectDb();
const brand = (await Brand.findOne({ slug: "demo" }))!;
const key = (await ApiKey.findOne({
  brandId: brand._id,
  type: "PUBLISHABLE",
  revokedAt: { $exists: false },
}).lean())!.token!;
const origin = new URL(base).origin;
const landmarks = canonicalLandmarksFor(900, 1200).map((p) => ({ ...p, z: 0 }));
const period = new Date().toISOString().slice(0, 7);
const usageBefore = (await UsageRecord.findOne({ brandId: brand._id, period }).lean())?.scans ?? 0;

interface Result {
  ok: boolean;
  status?: number;
  error?: string;
  createMs?: number;
  totalMs?: number;
  scanId?: string;
}

async function shopper(i: number): Promise<Result> {
  const ip = `10.42.${Math.floor(i / 250)}.${(i % 250) + 1}`;
  const anonId = `load${Date.now()}${i}`;
  const headers = { "x-skinscan-key": key, origin, "x-forwarded-for": ip, "x-anon-id": anonId };
  const t0 = performance.now();
  const c = await fetch(`${base}/api/v1/consents`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ anonId, ageConfirmed: true, noticeVersion: "load-1" }),
  });
  if (!c.ok) return { ok: false, status: c.status, error: "consent" };
  const { consentId } = (await c.json()) as { consentId: string };
  const image = await sharp({
    create: {
      width: 900,
      height: 1200,
      channels: 3,
      background: { r: 100 + (i % 150), g: 90 + (i % 40), b: 70 },
    },
  })
    .jpeg()
    .toBuffer();
  const form = new FormData();
  form.set("image", new Blob([new Uint8Array(image)], { type: "image/jpeg" }), "l.jpg");
  form.set(
    "meta",
    JSON.stringify({ consentId, anonId, landmarks, imageWidth: 900, imageHeight: 1200 }),
  );
  const s = await fetch(`${base}/api/v1/scans`, { method: "POST", headers, body: form });
  const createMs = performance.now() - t0;
  if (s.status !== 202 && s.status !== 200)
    return { ok: false, status: s.status, error: `create: ${(await s.text()).slice(0, 120)}` };
  const { scan } = (await s.json()) as { scan: { id: string; status: string } };
  for (let tries = 0; tries < 120; tries++) {
    const g = await fetch(`${base}/api/v1/scans/${scan.id}`, { headers });
    const body = (await g.json()) as { scan?: { status: string } };
    if (body.scan?.status === "COMPLETED")
      return { ok: true, createMs, totalMs: performance.now() - t0, scanId: scan.id };
    if (body.scan && body.scan.status !== "PROCESSING")
      return { ok: false, error: body.scan.status, scanId: scan.id };
    await new Promise((r) => setTimeout(r, 1000));
  }
  return { ok: false, error: "timeout", scanId: scan.id };
}

const pct = (xs: number[], p: number) =>
  xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] ?? 0;
console.log(`Load test: ${concurrency} concurrent shoppers → ${base}`);
const t0 = performance.now();
const results = await Promise.all(
  Array.from({ length: concurrency }, (_, i) =>
    shopper(i).catch((e: Error) => ({ ok: false, error: e.message }) as Result),
  ),
);
const wall = performance.now() - t0;
const ok = results.filter((r) => r.ok);
const create = ok.map((r) => r.createMs!);
const total = ok.map((r) => r.totalMs!);
console.log(`completed ${ok.length}/${results.length} in ${(wall / 1000).toFixed(1)}s`);
if (ok.length) {
  console.log(
    `upload+create  p50 ${pct(create, 50).toFixed(0)}ms  p95 ${pct(create, 95).toFixed(0)}ms`,
  );
  console.log(
    `end-to-end     p50 ${(pct(total, 50) / 1000).toFixed(1)}s  p95 ${(pct(total, 95) / 1000).toFixed(1)}s`,
  );
}
const failures = results.filter((r) => !r.ok);
if (failures.length) console.log("failures:", failures.slice(0, 5));

// Clean up: remove load-test scans and give their quota back.
const ids = results.map((r) => r.scanId).filter(Boolean);
await Scan.deleteMany({ _id: { $in: ids } });
await UsageRecord.updateOne({ brandId: brand._id, period }, { $set: { scans: usageBefore } });
await disconnectDb();
process.exit(failures.length ? 1 : 0);
