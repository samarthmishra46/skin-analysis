/**
 * Self-host MediaPipe assets on our own origin (apps/web/public/mediapipe) so scans don't depend
 * on third-party CDNs. Copies the bundle + wasm from node_modules and downloads the face model once.
 *   pnpm --filter @repo/widget mediapipe:sync
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const pkgDir = path.dirname(require.resolve("@mediapipe/tasks-vision"));
const out = path.resolve(import.meta.dirname, "../../../apps/web/public/mediapipe");
mkdirSync(path.join(out, "wasm"), { recursive: true });

copyFileSync(path.join(pkgDir, "vision_bundle.mjs"), path.join(out, "vision_bundle.mjs"));
for (const f of readdirSync(path.join(pkgDir, "wasm")))
  copyFileSync(path.join(pkgDir, "wasm", f), path.join(out, "wasm", f));
console.log(`copied bundle + wasm → ${out}`);

const model = path.join(out, "face_landmarker.task");
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
if (existsSync(model) && statSync(model).size > 1_000_000) {
  console.log("model already present");
} else {
  console.log("downloading face_landmarker.task …");
  try {
    const res = await fetch(MODEL_URL, { signal: AbortSignal.timeout(600_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    writeFileSync(model, Buffer.from(await res.arrayBuffer()));
    console.log(`model saved (${(statSync(model).size / 1e6).toFixed(1)} MB)`);
  } catch (err) {
    // Non-fatal: the widget falls back to the public CDN when the self-hosted model is missing.
    console.warn(
      `model download failed (${err instanceof Error ? err.message : err}); widget will use the CDN`,
    );
  }
}
