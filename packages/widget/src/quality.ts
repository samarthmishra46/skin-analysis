/**
 * Live capture quality gate (plan §3 Step B). Pure functions over landmarks, a transformation
 * matrix and grayscale pixels so they can be unit-tested without a camera.
 */

import type { Point } from "@repo/core";

export interface FaceBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export function faceBox(landmarks: readonly Point[]): FaceBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < Math.min(468, landmarks.length); i++) {
    const p = landmarks[i]!;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/**
 * Yaw / pitch / roll in degrees from Face Landmarker's 4x4 facial transformation matrix
 * (column-major `data`). Only magnitudes are used for gating, so the result is the same whether
 * the matrix is read row- or column-major.
 */
export function poseFromMatrix(data: ArrayLike<number>): {
  yaw: number;
  pitch: number;
  roll: number;
} {
  const m = (r: number, c: number) => data[c * 4 + r]!;
  const deg = 180 / Math.PI;
  const yaw = Math.atan2(m(0, 2), m(2, 2)) * deg;
  const pitch = Math.asin(Math.max(-1, Math.min(1, -m(1, 2)))) * deg;
  const roll = Math.atan2(m(1, 0), m(1, 1)) * deg;
  return { yaw, pitch, roll };
}

/** Fallback pose estimate from landmarks alone (nose vs cheek distances). */
export function poseFromLandmarks(l: readonly Point[]): { yaw: number; pitch: number } {
  const nose = l[1]!;
  const right = l[234]!; // subject's right cheek edge
  const left = l[454]!;
  const top = l[10]!;
  const chin = l[152]!;
  const dR = Math.abs(nose.x - right.x);
  const dL = Math.abs(left.x - nose.x);
  const yaw =
    Math.asin(Math.max(-1, Math.min(1, ((dL - dR) / (dL + dR || 1)) * 1.4))) * (180 / Math.PI);
  const vertical = (nose.y - top.y) / (chin.y - top.y || 1); // ~0.55 when frontal
  const pitch = (vertical - 0.55) * 120;
  return { yaw, pitch };
}

/** Mean luminance (0–255) of a grayscale buffer. */
export function meanLuma(gray: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < gray.length; i++) s += gray[i]!;
  return gray.length ? s / gray.length : 0;
}

/** RGBA → grayscale (Rec. 601). */
export function toGray(rgba: ArrayLike<number>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    out[j] = 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
  }
  return out;
}

/** Variance of the 4-neighbour Laplacian: low values mean a blurry (or heavily smoothed) image. */
export function laplacianVariance(gray: ArrayLike<number>, width: number, height: number): number {
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = gray[i - width]! + gray[i + width]! + gray[i - 1]! + gray[i + 1]! - 4 * gray[i]!;
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** Brightness difference between the left and right halves (0 = even light, 1 = one side black). */
export function sideShadow(gray: ArrayLike<number>, width: number, height: number): number {
  let l = 0;
  let r = 0;
  const half = Math.floor(width / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = gray[y * width + x]!;
      if (x < half) l += v;
      else r += v;
    }
  }
  const total = l + r;
  return total ? Math.abs(l - r) / total : 0;
}

export interface QualityInput {
  faces: number;
  landmarks?: readonly Point[];
  pose?: { yaw: number; pitch: number };
  /** Grayscale crop of the face region. */
  face?: { gray: ArrayLike<number>; width: number; height: number };
}

export type QualityHintId =
  | "no_face"
  | "multiple_faces"
  | "move_closer"
  | "move_back"
  | "center_face"
  | "face_forward"
  | "more_light"
  | "less_light"
  | "even_light"
  | "hold_still";

export interface QualityResult {
  ok: boolean;
  hints: QualityHintId[];
  metrics: Partial<{
    fill: number;
    yaw: number;
    pitch: number;
    luma: number;
    shadow: number;
    sharpness: number;
  }>;
}

export const QUALITY_THRESHOLDS = {
  minFill: 0.4,
  maxFill: 0.75,
  maxCenterOffset: 0.15,
  maxYaw: 15,
  maxPitch: 15,
  minLuma: 70,
  maxLuma: 215,
  maxShadow: 0.18,
  minSharpness: 40,
};

/** Evaluate one frame. `fill` is face height relative to frame height (plan: ~40–70%). */
export function evaluateQuality(input: QualityInput, t = QUALITY_THRESHOLDS): QualityResult {
  const hints: QualityHintId[] = [];
  const metrics: QualityResult["metrics"] = {};
  if (input.faces === 0 || !input.landmarks) return { ok: false, hints: ["no_face"], metrics };
  if (input.faces > 1) return { ok: false, hints: ["multiple_faces"], metrics };

  const box = faceBox(input.landmarks);
  metrics.fill = box.height;
  if (box.height < t.minFill) hints.push("move_closer");
  else if (box.height > t.maxFill) hints.push("move_back");
  if (
    Math.abs(box.cx - 0.5) > t.maxCenterOffset ||
    Math.abs(box.cy - 0.5) > t.maxCenterOffset + 0.05
  ) {
    hints.push("center_face");
  }

  const pose = input.pose ?? poseFromLandmarks(input.landmarks);
  metrics.yaw = pose.yaw;
  metrics.pitch = pose.pitch;
  if (Math.abs(pose.yaw) > t.maxYaw || Math.abs(pose.pitch) > t.maxPitch)
    hints.push("face_forward");

  if (input.face) {
    const { gray, width, height } = input.face;
    const luma = meanLuma(gray);
    const shadow = sideShadow(gray, width, height);
    const sharpness = laplacianVariance(gray, width, height);
    Object.assign(metrics, { luma, shadow, sharpness });
    if (luma < t.minLuma) hints.push("more_light");
    else if (luma > t.maxLuma) hints.push("less_light");
    else if (shadow > t.maxShadow) hints.push("even_light");
    if (sharpness < t.minSharpness) hints.push("hold_still");
  }
  return { ok: hints.length === 0, hints, metrics };
}
