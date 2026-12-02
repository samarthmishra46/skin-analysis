import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Point } from "../src/geometry";

const raw = readFileSync(
  fileURLToPath(new URL("./fixtures/canonical_face_model.obj", import.meta.url)),
  "utf8",
);

/** Canonical model vertices in 3D (x = subject's left, y = up). */
export const CANONICAL_3D: [number, number, number][] = raw
  .split("\n")
  .filter((l) => l.startsWith("v "))
  .map((l) => {
    const [, x, y, z] = l.trim().split(/\s+/).map(Number);
    return [x!, y!, z!];
  });

/**
 * Frontal projection into normalized image coords (x right, y down), as an unmirrored
 * camera would see it: the subject's left ends up on the image's right. Padded to
 * 478 entries to match Face Landmarker output.
 */
export function canonicalLandmarks(): Point[] {
  const xs = CANONICAL_3D.map((v) => v[0]);
  const ys = CANONICAL_3D.map((v) => v[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) * 1.2;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const pts = CANONICAL_3D.map(([x, y]) => ({
    x: 0.5 + (x - cx) / span,
    y: 0.5 - (y - cy) / span,
  }));
  // Iris landmarks (468–477) are not in the canonical model and no zone uses them.
  while (pts.length < 478) pts.push({ ...pts[263]! });
  return pts;
}
