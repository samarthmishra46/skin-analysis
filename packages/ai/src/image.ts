/**
 * Server-side image preparation: normalise the upload and draw the numbered zone overlay that is
 * sent to the model as a second image (plan §4.1).
 */

import { labelPoint, OVERLAY_ZONE_IDS, zoneShape, type Point } from "@repo/core";
import sharp, { type Metadata } from "sharp";

export const MAX_LONG_EDGE = 1280;
const MIN_SHORT_EDGE = 256;

export interface PreparedImage {
  /** Normalised JPEG sent to the model. */
  jpeg: Buffer;
  /** Same image with zones drawn on it, or null when no landmarks were provided. */
  overlay: Buffer | null;
  width: number;
  height: number;
}

export class ImageRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageRejectedError";
  }
}

const ZONE_COLOURS = ["#22d3ee", "#a3e635", "#f472b6", "#facc15", "#c084fc", "#fb923c"];

function zoneOverlaySvg(landmarks: readonly Point[], width: number, height: number): string {
  const stroke = Math.max(2, Math.round(Math.min(width, height) / 400));
  const font = Math.max(14, Math.round(Math.min(width, height) / 45));
  const parts: string[] = [];
  OVERLAY_ZONE_IDS.forEach((id, i) => {
    const shape = zoneShape(landmarks, id);
    const ring = (pts: Point[]) =>
      "M" +
      pts.map((p) => `${(p.x * width).toFixed(1)},${(p.y * height).toFixed(1)}`).join("L") +
      "Z";
    const d = ring(shape.outer) + shape.holes.map(ring).join("");
    const colour = ZONE_COLOURS[i % ZONE_COLOURS.length];
    parts.push(
      `<path d="${d}" fill="${colour}" fill-opacity="0.08" fill-rule="evenodd" stroke="${colour}" stroke-width="${stroke}" stroke-opacity="0.9"/>`,
    );
    const c = labelPoint(shape);
    const x = (c.x * width).toFixed(1);
    const y = (c.y * height).toFixed(1);
    parts.push(
      `<text x="${x}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${font}" font-weight="700" text-anchor="middle" dominant-baseline="middle" fill="#fff" stroke="#000" stroke-width="${Math.max(2, font / 6)}" paint-order="stroke">${i + 1}</text>`,
    );
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join("")}</svg>`;
}

/**
 * Decode, auto-orient, cap the long edge at 1280px, re-encode as JPEG q85 (strips EXIF/GPS), and
 * optionally render the zone overlay. Landmarks must be normalised to the uploaded image.
 */
export async function prepareImage(
  input: Buffer,
  landmarks?: readonly Point[] | null,
): Promise<PreparedImage> {
  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new ImageRejectedError("The file is not a readable image.");
  }
  if (!meta.width || !meta.height) throw new ImageRejectedError("The image has no dimensions.");

  const { data: jpeg, info } = await sharp(input)
    .rotate()
    .resize({
      width: MAX_LONG_EDGE,
      height: MAX_LONG_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  if (Math.min(info.width, info.height) < MIN_SHORT_EDGE) {
    throw new ImageRejectedError("The image is too small. Please use a clearer photo.");
  }

  let overlay: Buffer | null = null;
  if (landmarks && landmarks.length >= 468) {
    const svg = zoneOverlaySvg(landmarks, info.width, info.height);
    overlay = await sharp(jpeg)
      .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
      .jpeg({ quality: 80 })
      .toBuffer();
  }

  return { jpeg, overlay, width: info.width, height: info.height };
}

/**
 * Lightweight server re-check of the client's face gate, using the landmarks only (no model
 * call): the face must be inside the frame and a reasonable size. Returns issues, empty = ok.
 */
export function checkFaceGeometry(landmarks: readonly Point[]): string[] {
  const issues: string[] = [];
  const xs = landmarks.slice(0, 468).map((p) => p.x);
  const ys = landmarks.slice(0, 468).map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  if (![minX, maxX, minY, maxY].every(Number.isFinite)) return ["Face landmarks are invalid."];
  const w = maxX - minX;
  const h = maxY - minY;
  if (minX < -0.05 || maxX > 1.05 || minY < -0.05 || maxY > 1.05) {
    issues.push("Your face is partly outside the photo.");
  }
  if (Math.max(w, h) < 0.25) issues.push("Your face is too small in the photo. Move closer.");
  return issues;
}
