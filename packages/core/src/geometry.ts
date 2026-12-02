/**
 * Pure geometry helpers for placing markers on zones. Used by the widget (client) and by
 * the server when validating model-reported points.
 *
 * Coordinates are normalized image coordinates in [0, 1] (x right, y down), matching
 * MediaPipe Face Landmarker output.
 */

import { FACE_ZONES, type ZoneId } from "./zones";

export interface Point {
  x: number;
  y: number;
}

/** A zone resolved to concrete coordinates for one face. */
export interface ZoneShape {
  outer: Point[];
  holes: Point[][];
}

export function zoneShape(landmarks: readonly Point[], zoneId: ZoneId): ZoneShape {
  const zone = FACE_ZONES[zoneId];
  const pick = (ring: readonly number[]) =>
    ring.map((i) => {
      const p = landmarks[i];
      if (!p) throw new Error(`Landmark ${i} missing for zone ${zoneId}`);
      return { x: p.x, y: p.y };
    });
  return { outer: pick(zone.polygon), holes: (zone.holes ?? []).map(pick) };
}

/** Even-odd ray cast against a single ring. */
export function pointInRing(p: Point, ring: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function pointInShape(p: Point, shape: ZoneShape): boolean {
  return pointInRing(p, shape.outer) && !shape.holes.some((h) => pointInRing(p, h));
}

/** Signed area (positive = counter-clockwise in y-up; sign flips for y-down images). */
export function ringArea(ring: readonly Point[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j]!.x * ring[i]!.y - ring[i]!.x * ring[j]!.y;
  }
  return a / 2;
}

export function ringCentroid(ring: readonly Point[]): Point {
  const a = ringArea(ring);
  if (Math.abs(a) < 1e-12) {
    const n = ring.length;
    return {
      x: ring.reduce((s, p) => s + p.x, 0) / n,
      y: ring.reduce((s, p) => s + p.y, 0) / n,
    };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j]!.x * ring[i]!.y - ring[i]!.x * ring[j]!.y;
    cx += (ring[j]!.x + ring[i]!.x) * f;
    cy += (ring[j]!.y + ring[i]!.y) * f;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

/** x-coordinates where the horizontal line at `y` crosses the shape's edges. */
function scanlineCrossings(y: number, shape: ZoneShape): number[] {
  const xs: number[] = [];
  for (const ring of [shape.outer, ...shape.holes]) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!;
      const b = ring[j]!;
      if (a.y > y !== b.y > y) xs.push(((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x);
    }
  }
  return xs.sort((m, n) => m - n);
}

/**
 * A point guaranteed to lie inside the shape, close to its visual centre. The area
 * centroid is used when it is inside; otherwise (crescents like the under-eye, rings like
 * perioral) we take the midpoint of the widest inside span on horizontal scanlines near
 * the centroid.
 */
export function labelPoint(shape: ZoneShape): Point {
  const c = ringCentroid(shape.outer);
  if (pointInShape(c, shape)) return c;

  const ys = shape.outer.map((p) => p.y);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  let best: { point: Point; score: number } | null = null;
  const steps = 24;
  for (let s = 1; s < steps; s++) {
    const y = minY + ((maxY - minY) * s) / steps;
    const xs = scanlineCrossings(y, shape);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const width = xs[k + 1]! - xs[k]!;
      const mid = { x: (xs[k]! + xs[k + 1]!) / 2, y };
      // Prefer wide spans, penalise distance from the centroid.
      const score = width - 0.5 * Math.hypot(mid.x - c.x, mid.y - c.y);
      if (width > 0 && (!best || score > best.score)) best = { point: mid, score };
    }
  }
  return best?.point ?? c;
}

export function zoneLabelPoint(landmarks: readonly Point[], zoneId: ZoneId): Point {
  return labelPoint(zoneShape(landmarks, zoneId));
}

/**
 * Marker placement rule (plan §4.1): use the model's point only if it falls inside one of
 * the zones it named; otherwise fall back to the first zone's label point.
 */
export function resolveMarkerPoint(
  landmarks: readonly Point[],
  zones: readonly ZoneId[],
  modelPoint?: Point | null,
): { point: Point; source: "model" | "zone" } {
  if (zones.length === 0) throw new Error("resolveMarkerPoint needs at least one zone");
  if (modelPoint) {
    for (const z of zones) {
      if (pointInShape(modelPoint, zoneShape(landmarks, z))) {
        return { point: modelPoint, source: "model" };
      }
    }
  }
  return { point: zoneLabelPoint(landmarks, zones[0]!), source: "zone" };
}
