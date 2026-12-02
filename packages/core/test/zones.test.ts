import { describe, expect, it } from "vitest";
import {
  labelPoint,
  pointInRing,
  pointInShape,
  ringArea,
  ringCentroid,
  zoneShape,
  type Point,
} from "../src/geometry";
import { FACE_ZONES, OVERLAY_ZONE_IDS, ZONE_IDS } from "../src/zones";
import { CANONICAL_3D, canonicalLandmarks } from "./canonical";

const lm = canonicalLandmarks();

function cross(o: Point, a: Point, b: Point) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}
function segmentsCross(p1: Point, p2: Point, p3: Point, p4: Point) {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
function isSimple(ring: Point[]) {
  const n = ring.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsCross(ring[i]!, ring[(i + 1) % n]!, ring[j]!, ring[(j + 1) % n]!)) return false;
    }
  return true;
}

/** Index of the vertex mirrored across the face's midline in the canonical model. */
const mirrorIndex = CANONICAL_3D.map(([x, y, z]) => {
  let best = -1;
  let bestD = Infinity;
  CANONICAL_3D.forEach(([a, b, c], j) => {
    const d = (a + x) ** 2 + (b - y) ** 2 + (c - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = j;
    }
  });
  return best;
});

describe("face zones", () => {
  it("has a definition for every zone id, keyed consistently", () => {
    expect(Object.keys(FACE_ZONES).sort()).toEqual([...ZONE_IDS].sort());
    for (const id of ZONE_IDS) expect(FACE_ZONES[id].id).toBe(id);
  });

  it.each(ZONE_IDS)("%s uses valid, unique mesh indices", (id) => {
    const z = FACE_ZONES[id];
    for (const ring of [z.polygon, ...(z.holes ?? [])]) {
      expect(ring.length).toBeGreaterThanOrEqual(3);
      expect(new Set(ring).size).toBe(ring.length);
      for (const i of ring) expect(i >= 0 && i < 468).toBe(true);
    }
  });

  it.each(ZONE_IDS)("%s is a simple polygon with holes inside it", (id) => {
    const shape = zoneShape(lm, id);
    expect(isSimple(shape.outer)).toBe(true);
    expect(Math.abs(ringArea(shape.outer))).toBeGreaterThan(1e-4);
    for (const hole of shape.holes) {
      expect(isSimple(hole)).toBe(true);
      for (const p of hole) expect(pointInRing(p, shape.outer)).toBe(true);
    }
  });

  it.each(ZONE_IDS)("%s label point lies inside the zone", (id) => {
    const shape = zoneShape(lm, id);
    expect(pointInShape(labelPoint(shape), shape)).toBe(true);
  });

  it("left zones are exact mirrors of right zones", () => {
    for (const id of ZONE_IDS) {
      const z = FACE_ZONES[id];
      if (!z.mirror) continue;
      const m = FACE_ZONES[z.mirror];
      expect(m.mirror).toBe(id);
      expect(m.polygon).toEqual(z.polygon.map((i) => mirrorIndex[i]));
    }
  });

  it("midline zones are symmetric", () => {
    for (const id of [
      "forehead",
      "glabella",
      "nose_bridge",
      "nose_tip",
      "perioral",
      "chin",
      "full_face",
    ] as const) {
      const ring = FACE_ZONES[id].polygon;
      expect(new Set(ring.map((i) => mirrorIndex[i]))).toEqual(new Set(ring));
    }
  });

  it("left_* zones sit on the image right for an unmirrored photo", () => {
    for (const id of ZONE_IDS) {
      const c = ringCentroid(zoneShape(lm, id).outer);
      if (id.startsWith("left_")) expect(c.x).toBeGreaterThan(0.5);
      if (id.startsWith("right_")) expect(c.x).toBeLessThan(0.5);
    }
  });

  it("forehead is above the eyes, chin below the mouth", () => {
    const cy = (id: (typeof ZONE_IDS)[number]) => ringCentroid(zoneShape(lm, id).outer).y;
    expect(cy("forehead")).toBeLessThan(cy("left_upper_eyelid"));
    expect(cy("left_under_eye")).toBeLessThan(cy("left_cheek"));
    expect(cy("perioral")).toBeLessThan(cy("chin"));
  });

  it("overlay zones exclude full_face", () => {
    expect(OVERLAY_ZONE_IDS).not.toContain("full_face");
    expect(OVERLAY_ZONE_IDS).toHaveLength(ZONE_IDS.length - 1);
  });
});
