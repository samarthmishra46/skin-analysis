import { canonicalLandmarksFor } from "@repo/core/testing";
import { describe, expect, it } from "vitest";
import {
  evaluateQuality,
  faceBox,
  laplacianVariance,
  poseFromLandmarks,
  poseFromMatrix,
  sideShadow,
  toGray,
} from "../src/quality";

const canonical = canonicalLandmarksFor(1000, 1000); // face fills ~83% of the frame

function flat(v: number, n = 64 * 64) {
  return new Uint8ClampedArray(n).fill(v);
}
function checker(n = 64) {
  const g = new Uint8ClampedArray(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g[y * n + x] = (x + y) % 2 ? 200 : 60;
  return g;
}
const scale = (f: number) =>
  canonical.map((p) => ({ x: 0.5 + (p.x - 0.5) * f, y: 0.5 + (p.y - 0.5) * f }));
const lm = scale(0.7); // ~58% fill: a well-framed selfie

describe("geometry helpers", () => {
  it("faceBox measures the canonical face", () => {
    const b = faceBox(lm);
    expect(b.height).toBeGreaterThan(0.5);
    expect(b.height).toBeLessThan(0.65);
    expect(Math.abs(b.cx - 0.5)).toBeLessThan(0.02);
  });

  it("pose from an identity matrix is frontal; a 30° yaw is detected either way round", () => {
    const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    expect(poseFromMatrix(id)).toMatchObject({ yaw: 0, roll: 0 });
    const a = (30 * Math.PI) / 180;
    // rotation about Y, column-major
    const yawM = [
      Math.cos(a),
      0,
      -Math.sin(a),
      0,
      0,
      1,
      0,
      0,
      Math.sin(a),
      0,
      Math.cos(a),
      0,
      0,
      0,
      0,
      1,
    ];
    expect(Math.abs(poseFromMatrix(yawM).yaw)).toBeCloseTo(30, 3);
    const transposed = [
      Math.cos(a),
      0,
      Math.sin(a),
      0,
      0,
      1,
      0,
      0,
      -Math.sin(a),
      0,
      Math.cos(a),
      0,
      0,
      0,
      0,
      1,
    ];
    expect(Math.abs(poseFromMatrix(transposed).yaw)).toBeCloseTo(30, 3);
  });

  it("landmark pose estimate is near-frontal for the canonical face", () => {
    const p = poseFromLandmarks(lm);
    expect(Math.abs(p.yaw)).toBeLessThan(5);
    expect(Math.abs(p.pitch)).toBeLessThan(15);
  });

  it("pixel metrics: blur, shadow, gray conversion", () => {
    expect(laplacianVariance(flat(128), 64, 64)).toBe(0);
    expect(laplacianVariance(checker(), 64, 64)).toBeGreaterThan(1000);
    const half = new Uint8ClampedArray(64 * 64);
    for (let i = 0; i < half.length; i++) half[i] = i % 64 < 32 ? 30 : 200;
    expect(sideShadow(half, 64, 64)).toBeGreaterThan(0.5);
    expect(sideShadow(flat(120), 64, 64)).toBe(0);
    expect([...toGray([255, 255, 255, 255, 0, 0, 0, 255])]).toEqual([255, 0]);
  });
});

describe("evaluateQuality", () => {
  const goodFace = { gray: checker(), width: 64, height: 64 };

  it("passes a well-framed, lit, sharp, frontal face", () => {
    const q = evaluateQuality({
      faces: 1,
      landmarks: lm,
      pose: { yaw: 2, pitch: -3 },
      face: goodFace,
    });
    expect(q.hints).toEqual([]);
    expect(q.ok).toBe(true);
  });

  it("asks for exactly one face", () => {
    expect(evaluateQuality({ faces: 0 }).hints).toEqual(["no_face"]);
    expect(evaluateQuality({ faces: 2, landmarks: lm }).hints).toEqual(["multiple_faces"]);
  });

  it("guides distance, centring and pose", () => {
    expect(
      evaluateQuality({ faces: 1, landmarks: scale(0.4), pose: { yaw: 0, pitch: 0 } }).hints,
    ).toContain("move_closer");
    expect(
      evaluateQuality({ faces: 1, landmarks: scale(1.0), pose: { yaw: 0, pitch: 0 } }).hints,
    ).toContain("move_back");
    const shifted = lm.map((p) => ({ x: p.x + 0.25, y: p.y }));
    expect(
      evaluateQuality({ faces: 1, landmarks: shifted, pose: { yaw: 0, pitch: 0 } }).hints,
    ).toContain("center_face");
    expect(
      evaluateQuality({ faces: 1, landmarks: lm, pose: { yaw: 25, pitch: 0 } }).hints,
    ).toContain("face_forward");
  });

  it("checks light and sharpness", () => {
    const pose = { yaw: 0, pitch: 0 };
    expect(
      evaluateQuality({
        faces: 1,
        landmarks: lm,
        pose,
        face: { gray: flat(30), width: 64, height: 64 },
      }).hints,
    ).toEqual(expect.arrayContaining(["more_light", "hold_still"]));
    expect(
      evaluateQuality({
        faces: 1,
        landmarks: lm,
        pose,
        face: { gray: flat(240), width: 64, height: 64 },
      }).hints,
    ).toContain("less_light");
  });
});
