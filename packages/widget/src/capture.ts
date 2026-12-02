/**
 * Camera + upload capture with the live quality gate (plan §3 Step B).
 * The preview is mirrored like a selfie camera, but the captured image is NOT mirrored, so
 * `left_*` zones stay on the subject's left.
 */

import type { Point } from "@repo/core";
import { canonicalLandmarksFor } from "@repo/core/testing";
import { COPY, HINTS } from "./copy";
import { h } from "./dom";
import type { Landmarker } from "./mediapipe";
import { evaluateQuality, faceBox, poseFromMatrix, toGray, type QualityResult } from "./quality";

export const MAX_EDGE = 1280;
const STABLE_MS = 700;

export interface CapturedPhoto {
  canvas: HTMLCanvasElement;
  blob: Blob;
  dataUrl: string;
  landmarks: { x: number; y: number; z: number }[];
  width: number;
  height: number;
  /** Non-blocking warnings (uploads only). */
  warnings: string[];
}

export class CaptureError extends Error {}

function scaledCanvas(source: CanvasImageSource, sw: number, sh: number): HTMLCanvasElement {
  const scale = Math.min(1, MAX_EDGE / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function faceCropGray(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  landmarks: readonly Point[],
  size = 96,
) {
  const box = faceBox(landmarks);
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const x = Math.max(0, box.minX * sw);
  const y = Math.max(0, box.minY * sh);
  const w = Math.min(sw - x, box.width * sw);
  const hgt = Math.min(sh - y, box.height * sh);
  if (w < 4 || hgt < 4) return undefined;
  ctx.drawImage(source, x, y, w, hgt, 0, 0, size, size);
  return { gray: toGray(ctx.getImageData(0, 0, size, size).data), width: size, height: size };
}

function analyseFrame(
  landmarker: Landmarker,
  source: HTMLVideoElement | HTMLCanvasElement,
  sw: number,
  sh: number,
): {
  quality: QualityResult;
  landmarks: Point[] | null;
  raw: { x: number; y: number; z: number }[] | null;
} {
  const res = landmarker.detect(source);
  const faces = res.faceLandmarks.length;
  const raw = faces === 1 ? res.faceLandmarks[0]!.map(({ x, y, z }) => ({ x, y, z })) : null;
  const matrix = res.facialTransformationMatrixes?.[0]?.data;
  const quality = evaluateQuality({
    faces,
    landmarks: raw ?? undefined,
    pose: matrix ? poseFromMatrix(matrix) : undefined,
    face: raw ? faceCropGray(source, sw, sh, raw) : undefined,
  });
  return { quality, landmarks: raw, raw };
}

async function finalize(
  canvas: HTMLCanvasElement,
  landmarks: { x: number; y: number; z: number }[],
  warnings: string[],
): Promise<CapturedPhoto> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new CaptureError("Could not encode the photo."))),
      "image/jpeg",
      0.85,
    ),
  );
  return {
    canvas,
    blob,
    dataUrl: canvas.toDataURL("image/jpeg", 0.85),
    landmarks,
    width: canvas.width,
    height: canvas.height,
    warnings,
  };
}

/** Analyse an uploaded photo: exactly one face required; lighting/pose issues become warnings. */
export async function fromUpload(
  file: File,
  landmarker: Landmarker,
  devFakeFace = false,
): Promise<CapturedPhoto> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && file.type !== "") {
    throw new CaptureError("Please choose a JPEG, PNG or WebP photo.");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new CaptureError("We couldn't open that photo. Try a JPEG or PNG.");
  }
  const canvas = scaledCanvas(bitmap, bitmap.width, bitmap.height);
  bitmap.close?.();
  const { quality, raw } = analyseFrame(landmarker, canvas, canvas.width, canvas.height);
  if (!raw) {
    if (devFakeFace) {
      const fake = canonicalLandmarksFor(canvas.width, canvas.height).map((p) => ({ ...p, z: 0 }));
      return finalize(canvas, fake, ["Dev mode: no face found, using a placeholder face mesh."]);
    }
    throw new CaptureError(
      quality.hints.includes("multiple_faces")
        ? HINTS.multiple_faces
        : "We couldn't find a face. Use a clear, front-facing selfie.",
    );
  }
  if ((quality.metrics.fill ?? 0) < 0.2)
    throw new CaptureError("Your face is too small in this photo. Use a closer selfie.");
  const warnings = quality.hints
    .filter((h) => h !== "hold_still" && h !== "center_face")
    .map((h) => HINTS[h]);
  return finalize(canvas, raw, warnings);
}

/**
 * Live camera view. Resolves with the captured photo when the shopper presses the shutter (only
 * enabled after the quality gate has passed steadily for STABLE_MS).
 */
export class CameraCapture {
  readonly el: HTMLElement;
  private video = h("video", {
    playsinline: true,
    muted: true,
    autoplay: true,
    class: "mirror",
  }) as HTMLVideoElement;
  private overlay = h("canvas") as HTMLCanvasElement;
  private hint = h(
    "div",
    { class: "hint", role: "status", "aria-live": "polite" },
    COPY.loadingCamera,
  );
  private shutter = h(
    "button",
    { class: "btn block", disabled: true },
    COPY.capture,
  ) as HTMLButtonElement;
  private stream: MediaStream | null = null;
  private raf = 0;
  private lastDetect = 0;
  private okSince = 0;
  private lastLandmarks: { x: number; y: number; z: number }[] | null = null;
  private resolveCapture?: (p: CapturedPhoto) => void;

  constructor(private landmarker: Landmarker) {
    this.el = h(
      "div",
      { style: "display:grid;gap:12px" },
      h("div", { class: "stage" }, this.video, this.overlay, this.hint),
      this.shutter,
    );
    this.shutter.addEventListener("click", () => void this.capture());
  }

  /** Starts the camera. Throws CaptureError if permission is denied or no camera exists. */
  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new CaptureError(COPY.cameraDenied);
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } },
      });
    } catch {
      throw new CaptureError(COPY.cameraDenied);
    }
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => {});
    this.loop();
  }

  next(): Promise<CapturedPhoto> {
    return new Promise((resolve) => (this.resolveCapture = resolve));
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const v = this.video;
    if (v.readyState < 2 || !v.videoWidth) return;
    const now = performance.now();
    if (now - this.lastDetect < 66) return; // ~15 fps is plenty for gating
    this.lastDetect = now;
    let result: ReturnType<typeof analyseFrame>;
    try {
      result = analyseFrame(this.landmarker, v, v.videoWidth, v.videoHeight);
    } catch {
      return;
    }
    this.lastLandmarks = result.raw;
    const q = result.quality;
    if (q.ok) this.okSince ||= now;
    else this.okSince = 0;
    const ready = q.ok && now - this.okSince >= STABLE_MS;
    this.shutter.disabled = !ready;
    this.hint.textContent = q.ok
      ? ready
        ? "Perfect — hold still"
        : "Almost there…"
      : HINTS[q.hints[0]!];
    this.hint.classList.toggle("ok", q.ok);
    this.drawGuide(q.ok, result.landmarks);
  };

  private drawGuide(ok: boolean, landmarks: Point[] | null) {
    const c = this.overlay;
    const rect = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(rect.width * dpr)) {
      c.width = Math.round(rect.width * dpr);
      c.height = Math.round(rect.height * dpr);
    }
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    // Dim outside the oval.
    const cx = c.width / 2;
    const cy = c.height * 0.48;
    const rx = c.width * 0.34;
    const ry = c.height * 0.36;
    ctx.fillStyle = "rgba(0,0,0,.35)";
    ctx.beginPath();
    ctx.rect(0, 0, c.width, c.height);
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill("evenodd");
    ctx.strokeStyle = ok ? "#22c55e" : "rgba(255,255,255,.85)";
    ctx.lineWidth = 3 * dpr;
    ctx.setLineDash(ok ? [] : [10 * dpr, 8 * dpr]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Sparse landmark dots so shoppers see the face being tracked (mirrored like the preview).
    if (landmarks) {
      const v = this.video;
      const { sx, sy, ox, oy } = coverTransform(v.videoWidth, v.videoHeight, c.width, c.height);
      ctx.fillStyle = ok ? "rgba(34,197,94,.8)" : "rgba(255,255,255,.6)";
      for (let i = 0; i < 468; i += 6) {
        const p = landmarks[i]!;
        const x = c.width - (p.x * v.videoWidth * sx + ox);
        ctx.fillRect(x - dpr, p.y * v.videoHeight * sy + oy - dpr, 2 * dpr, 2 * dpr);
      }
    }
  }

  private async capture() {
    const v = this.video;
    if (!v.videoWidth) return;
    this.shutter.disabled = true;
    const canvas = scaledCanvas(v, v.videoWidth, v.videoHeight); // unmirrored frame
    const { raw } = analyseFrame(this.landmarker, canvas, canvas.width, canvas.height);
    const landmarks = raw ?? this.lastLandmarks;
    if (!landmarks) {
      this.shutter.disabled = false;
      return;
    }
    this.stop();
    this.resolveCapture?.(await finalize(canvas, landmarks, []));
  }
}

/** object-fit: cover mapping from source pixels to a target box. */
export function coverTransform(sw: number, sh: number, tw: number, th: number) {
  const scale = Math.max(tw / sw, th / sh);
  return { sx: scale, sy: scale, ox: (tw - sw * scale) / 2, oy: (th - sh * scale) / 2 };
}
