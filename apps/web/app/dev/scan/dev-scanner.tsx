"use client";

import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";

const MP_VERSION = "1.2.3";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/** MediaPipe needs WebGL2 to read images, even with the CPU delegate. */
function hasWebGl2(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

let landmarkerPromise: Promise<FaceLandmarker> | null = null;
function getLandmarker() {
  landmarkerPromise ??= (async () => {
    if (!hasWebGl2())
      throw new Error(
        "WebGL2 is not available in this browser (turn on hardware acceleration: chrome://settings/system, check chrome://gpu)",
      );
    const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const create = (delegate: "GPU" | "CPU") =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: "IMAGE",
        numFaces: 2,
      });
    try {
      return await create("GPU");
    } catch {
      return await create("CPU");
    }
  })();
  // Don't cache a failure: allow a retry after the user fixes the browser setting.
  landmarkerPromise.catch(() => (landmarkerPromise = null));
  return landmarkerPromise;
}

type Landmark = { x: number; y: number; z: number };

/** Real landmarks, or null when MediaPipe can't run here (no WebGL2). Throws on 0 or 2+ faces. */
async function detectLandmarks(
  canvas: HTMLCanvasElement,
  log: (line: string) => void,
): Promise<Landmark[] | null> {
  let detection;
  try {
    const landmarker = await getLandmarker();
    detection = landmarker.detect(canvas);
  } catch (err) {
    log(`face landmarker unavailable: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
  log(`faces detected: ${detection.faceLandmarks.length}`);
  if (detection.faceLandmarks.length !== 1) throw new Error("Need exactly one face in the photo.");
  return detection.faceLandmarks[0]!.map(({ x, y, z }) => ({ x, y, z }));
}

function anonId() {
  const k = "skinscan_anon";
  let v = localStorage.getItem(k);
  if (!v) {
    v = crypto.randomUUID().replaceAll("-", "");
    localStorage.setItem(k, v);
  }
  return v;
}

async function toCanvas(file: Blob, maxEdge = 1280): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function DevScanner({ publishableKey }: { publishableKey: string }) {
  const [log, setLog] = useState<string[]>([]);
  const [result, setResult] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const add = (line: string) =>
    setLog((l) => [...l, `${new Date().toLocaleTimeString()}  ${line}`]);

  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
  }, [stream]);
  // Release the camera when leaving the page.
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  }

  async function startCamera() {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera needs a secure origin (https or localhost).");
      return;
    }
    try {
      setStream(
        await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1280 } },
          audio: false,
        }),
      );
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      setCameraError(
        name === "NotAllowedError"
          ? "Camera permission was denied. Allow it in the browser's site settings."
          : name === "NotFoundError"
            ? "No camera found on this device."
            : `Could not open the camera${err instanceof Error ? `: ${err.message}` : ""}.`,
      );
    }
  }

  /** Grab the current frame. The preview is mirrored; the capture is not (anatomical sides). */
  async function capture() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/jpeg", 0.92));
    stopCamera();
    await run(blob);
  }

  async function run(file: Blob) {
    setBusy(true);
    setResult(null);
    setLog([]);
    try {
      const canvas = await toCanvas(file);
      add(`image ${canvas.width}x${canvas.height}`);
      add("loading face landmarker…");
      let landmarks = await detectLandmarks(canvas, add);
      if (!landmarks) {
        // Same placeholder the widget's dev-fake-face uses: the real photo is still analysed,
        // only zone outlines/markers are approximate.
        const { canonicalLandmarksFor } = await import("@repo/core/testing");
        landmarks = canonicalLandmarksFor(canvas.width, canvas.height).map((p) => ({ ...p, z: 0 }));
        add("using a placeholder face mesh (dev only): zone markers will be approximate");
      }

      const p = preview.current!;
      p.width = canvas.width;
      p.height = canvas.height;
      const ctx = p.getContext("2d")!;
      ctx.drawImage(canvas, 0, 0);
      ctx.fillStyle = "rgba(34,211,238,0.9)";
      for (const l of landmarks) ctx.fillRect(l.x * p.width - 1, l.y * p.height - 1, 2, 2);

      const headers = { "x-skinscan-key": publishableKey };
      const id = anonId();
      const consentRes = await fetch("/api/v1/consents", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          anonId: id,
          ageConfirmed: true,
          noticeVersion: "dev-1",
          retainImage: false,
        }),
      });
      const consent = await consentRes.json();
      if (!consentRes.ok) throw new Error(consent.error?.message ?? "consent failed");
      add(`consent ${consent.consentId}`);

      const blob = await new Promise<Blob>((res) =>
        canvas.toBlob((b) => res(b!), "image/jpeg", 0.85),
      );
      const form = new FormData();
      form.set("image", blob, "selfie.jpg");
      form.set(
        "meta",
        JSON.stringify({
          consentId: consent.consentId,
          anonId: id,
          landmarks,
          imageWidth: canvas.width,
          imageHeight: canvas.height,
        }),
      );
      const t0 = performance.now();
      const scanRes = await fetch("/api/v1/scans", { method: "POST", headers, body: form });
      const created = await scanRes.json();
      if (!scanRes.ok) throw new Error(created.error?.message ?? "scan failed");
      add(`scan ${created.scan.id} (${created.cached ? "cached" : created.scan.status})`);
      if (created.cached) {
        setResult(created.scan);
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const es = new EventSource(
          `/api/v1/scans/${created.scan.id}/events?key=${encodeURIComponent(publishableKey)}&anonId=${id}`,
        );
        es.addEventListener("progress", (e) =>
          add(`progress: ${JSON.parse((e as MessageEvent).data).message}`),
        );
        es.addEventListener("result", (e) => {
          const { scan } = JSON.parse((e as MessageEvent).data);
          add(
            `done in ${((performance.now() - t0) / 1000).toFixed(1)}s${scan.demo ? " (demo/mock result)" : ""}`,
          );
          setResult(scan);
          es.close();
          resolve();
        });
        es.addEventListener("failed", (e) => {
          const data = JSON.parse((e as MessageEvent).data);
          setResult(data.scan ?? data);
          es.close();
          reject(new Error(data.scan?.error ?? data.error ?? "failed"));
        });
        es.addEventListener("timeout", () => {
          es.close();
          reject(new Error("timed out"));
        });
      });
    } catch (err) {
      add(`error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label
          className={buttonVariants({
            className: busy ? "pointer-events-none cursor-pointer opacity-50" : "cursor-pointer",
          })}
        >
          Upload photo
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ""; // allow re-selecting the same file
              if (f) {
                stopCamera();
                void run(f);
              }
            }}
            className="sr-only"
            data-testid="file"
          />
        </label>
        {stream ? (
          <>
            <Button onClick={capture} disabled={busy} data-testid="capture">
              Take photo
            </Button>
            <Button variant="outline" onClick={stopCamera}>
              Close camera
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={startCamera} disabled={busy} data-testid="camera">
            Use camera
          </Button>
        )}
        <span className="text-xs text-neutral-500">
          One face, front-on, even light. JPEG, PNG or WebP.
        </span>
      </div>
      {cameraError && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          {cameraError}
        </p>
      )}
      {stream && (
        <video
          ref={video}
          autoPlay
          playsInline
          muted
          className="max-h-96 w-auto -scale-x-100 rounded-lg bg-black"
          data-testid="camera-preview"
        />
      )}
      <canvas ref={preview} className="max-h-96 w-auto rounded-lg" />
      <pre className="rounded-lg bg-neutral-100 p-3 text-xs dark:bg-neutral-900" data-testid="log">
        {log.join("\n") || "Upload a photo or use the camera to start."}
      </pre>
      {result !== null && (
        <pre
          className="max-h-[32rem] overflow-auto rounded-lg bg-neutral-900 p-3 text-xs text-green-300"
          data-testid="result"
        >
          {JSON.stringify(result, null, 2)}
        </pre>
      )}
    </div>
  );
}
