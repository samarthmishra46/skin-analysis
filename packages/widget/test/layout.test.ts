import { describe, expect, it } from "vitest";
import { hasOverlap, layoutLabels, type Anchor } from "../src/layout";

const opts = { imageWidth: 900, imageHeight: 1200, labelHeight: 50, gap: 10, margin: 20 };

describe("layoutLabels", () => {
  it("puts labels on the side of their marker without overlaps", () => {
    const anchors: Anchor[] = [
      { id: "a", x: 300, y: 500, width: 200 },
      { id: "b", x: 320, y: 510, width: 160 },
      { id: "c", x: 600, y: 505, width: 180 },
      { id: "d", x: 290, y: 515, width: 220 },
    ];
    const placed = layoutLabels(anchors, opts);
    expect(placed).toHaveLength(4);
    expect(hasOverlap(placed)).toBe(false);
    expect(placed.find((p) => p.id === "c")!.side).toBe("right");
    expect(placed.find((p) => p.id === "a")!.side).toBe("left");
    for (const p of placed) {
      expect(p.y).toBeGreaterThanOrEqual(opts.margin);
      expect(p.y + p.height).toBeLessThanOrEqual(opts.imageHeight - opts.margin + 0.001);
    }
  });

  it("keeps vertical order within a column", () => {
    const anchors: Anchor[] = [100, 900, 400, 600].map((y, i) => ({
      id: String(i),
      x: 200,
      y,
      width: 150,
    }));
    const left = layoutLabels(anchors, opts)
      .filter((p) => p.side === "left")
      .sort((a, b) => a.y - b.y);
    expect(left.map((p) => p.anchorY)).toEqual([100, 400, 600, 900]);
  });

  it("handles many labels near the bottom edge (stack pulled back up)", () => {
    const anchors: Anchor[] = Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      x: 200,
      y: 1150 + i,
      width: 150,
    }));
    const placed = layoutLabels(anchors, opts);
    expect(hasOverlap(placed)).toBe(false);
    expect(Math.max(...placed.map((p) => p.y + p.height))).toBeLessThanOrEqual(1180 + 0.001);
  });

  it("rebalances to the other side when one side overflows", () => {
    const small = { ...opts, imageHeight: 300 };
    const anchors: Anchor[] = Array.from({ length: 7 }, (_, i) => ({
      id: String(i),
      x: 100 + i,
      y: 150,
      width: 150,
    }));
    const placed = layoutLabels(anchors, small);
    expect(placed.some((p) => p.side === "right")).toBe(true);
    expect(hasOverlap(placed)).toBe(false);
  });
});
