/**
 * Lazy MediaPipe Face Landmarker. Nothing loads until the shopper opens the scanner, so the
 * storefront pays no cost for the widget being on the page (App Store performance requirement).
 */

import type * as Vision from "@mediapipe/tasks-vision";
import type { FaceLandmarker, FaceLandmarkerResult } from "@mediapipe/tasks-vision";
import { COPY } from "./copy";

export const MEDIAPIPE_VERSION = "1.2.3";

export interface MediaPipeAssets {
  bundleUrl: string;
  wasmBase: string;
  modelUrl: string;
}

/** Override with `assets-base` to self-host (expects vision_bundle.mjs, wasm/, face_landmarker.task). */
export function mediaPipeAssets(base?: string | null): MediaPipeAssets {
  if (base) {
    const b = base.replace(/\/+$/, "");
    return {
      bundleUrl: `${b}/vision_bundle.mjs`,
      wasmBase: `${b}/wasm`,
      modelUrl: `${b}/face_landmarker.task`,
    };
  }
  const cdn = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;
  return {
    bundleUrl: `${cdn}/vision_bundle.mjs`,
    wasmBase: `${cdn}/wasm`,
    modelUrl:
      "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
  };
}

export interface Landmarker {
  detect(source: HTMLVideoElement | HTMLCanvasElement): FaceLandmarkerResult;
  /** Mesh edges for the scan animation. */
  tessellation: { start: number; end: number }[];
}

/** The scanner can't run here; the message is shopper-facing. */
export class ScannerUnavailableError extends Error {}

/** MediaPipe needs WebGL2 to read frames, even with the CPU delegate (it hangs or throws without). */
export function hasWebGl2(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

/** Per asset source: bundle + wasm + model download on a slow mobile connection. */
export const SOURCE_TIMEOUT_MS = 45_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new ScannerUnavailableError(COPY.scannerTimeout)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e: unknown) => (clearTimeout(t), reject(e)),
    );
  });
}

let loading: Promise<Landmarker> | null = null;

/** Try asset sources in order (self-hosted first, public CDN as fallback). Never hangs forever. */
export function loadLandmarker(
  sources: MediaPipeAssets | MediaPipeAssets[],
  timeoutMs = SOURCE_TIMEOUT_MS,
): Promise<Landmarker> {
  const list = Array.isArray(sources) ? sources : [sources];
  if (!hasWebGl2()) return Promise.reject(new ScannerUnavailableError(COPY.noWebGl));
  loading ??= (async () => {
    let lastError: unknown;
    for (const assets of list) {
      try {
        return await withTimeout(createLandmarker(assets), timeoutMs);
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError;
  })().catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}

async function createLandmarker(assets: MediaPipeAssets): Promise<Landmarker> {
  {
    const vision = (await import(/* @vite-ignore */ assets.bundleUrl)) as typeof Vision;
    const fileset = await vision.FilesetResolver.forVisionTasks(assets.wasmBase);
    const create = (delegate: "GPU" | "CPU") =>
      vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: assets.modelUrl, delegate },
        runningMode: "VIDEO",
        numFaces: 2,
        outputFacialTransformationMatrixes: true,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
      });
    let landmarker: FaceLandmarker;
    try {
      landmarker = await create("GPU");
    } catch {
      landmarker = await create("CPU"); // low-end Android / no WebGL2
    }
    let lastTs = 0;
    return {
      detect(source: HTMLVideoElement | HTMLCanvasElement) {
        // VIDEO mode needs strictly increasing timestamps, also for still canvases.
        lastTs = Math.max(lastTs + 1, Math.round(performance.now()));
        return landmarker.detectForVideo(source, lastTs);
      },
      tessellation: vision.FaceLandmarker.FACE_LANDMARKS_TESSELATION.map((c) => ({
        start: c.start,
        end: c.end,
      })),
    };
  }
}
