import { describe, expect, it } from "vitest";
import { pointInShape, resolveMarkerPoint, zoneLabelPoint, zoneShape } from "../src/geometry";
import { canonicalLandmarks } from "./canonical";

const lm = canonicalLandmarks();

describe("resolveMarkerPoint", () => {
  it("uses the model point when it falls inside a named zone", () => {
    const inside = zoneLabelPoint(lm, "nose_tip");
    expect(resolveMarkerPoint(lm, ["nose_tip"], inside)).toEqual({
      point: inside,
      source: "model",
    });
  });

  it("accepts the point if it is inside any of the named zones", () => {
    const onChin = zoneLabelPoint(lm, "chin");
    expect(resolveMarkerPoint(lm, ["nose_tip", "chin"], onChin).source).toBe("model");
  });

  it("falls back to the first zone's label point when the model point is outside", () => {
    const forehead = zoneLabelPoint(lm, "forehead");
    const r = resolveMarkerPoint(lm, ["left_cheek"], forehead);
    expect(r.source).toBe("zone");
    expect(pointInShape(r.point, zoneShape(lm, "left_cheek"))).toBe(true);
  });

  it("falls back when no point is given", () => {
    expect(resolveMarkerPoint(lm, ["chin"]).source).toBe("zone");
    expect(resolveMarkerPoint(lm, ["chin"], null).source).toBe("zone");
  });

  it("never places a perioral marker on the lips (hole)", () => {
    const lipsCentre = { x: 0.5, y: zoneLabelPoint(lm, "perioral").y };
    const shape = zoneShape(lm, "perioral");
    const r = resolveMarkerPoint(lm, ["perioral"], lipsCentre);
    expect(pointInShape(r.point, shape)).toBe(true);
  });

  it("throws without zones", () => {
    expect(() => resolveMarkerPoint(lm, [])).toThrow();
  });
});
