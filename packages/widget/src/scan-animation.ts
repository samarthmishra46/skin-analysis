/**
 * Scan animation (plan §3 Step C): the real face-mesh tessellation fades in edge by edge from the
 * top, a glowing scan line sweeps down on a loop and brightens the mesh as it passes, and face
 * zones pulse in sequence. Reduced motion → static mesh, no sweep.
 */

import { zoneShape, type Point, type ZoneId } from "@repo/core/taxonomy";
import { prefersReducedMotion } from "./dom";

const SWEEP_MS = 2200;
const REVEAL_MS = 1400;
const ZONE_SEQUENCE: ZoneId[] = [
  "forehead",
  "glabella",
  "nose_bridge",
  "nose_tip",
  "left_cheek",
  "right_cheek",
  "left_under_eye",
  "right_under_eye",
  "chin",
  "left_jawline",
  "right_jawline",
];

export class ScanAnimation {
  readonly canvas: HTMLCanvasElement;
  private raf = 0;
  private start = 0;
  private edges: { a: number; b: number; y: number }[];
  private reduced = prefersReducedMotion();
  private finishing: (() => void) | null = null;
  private img: HTMLImageElement;

  constructor(
    private photo: { dataUrl: string; width: number; height: number },
    private landmarks: readonly Point[],
    tessellation: { start: number; end: number }[],
    private accent: string,
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = photo.width;
    this.canvas.height = photo.height;
    this.canvas.setAttribute("aria-hidden", "true");
    this.img = new Image();
    this.img.src = photo.dataUrl;
    this.edges = tessellation
      .filter((e) => landmarks[e.start] && landmarks[e.end])
      .map((e) => ({ a: e.start, b: e.end, y: (landmarks[e.start]!.y + landmarks[e.end]!.y) / 2 }))
      .sort((p, q) => p.y - q.y);
  }

  play(): void {
    this.start = performance.now();
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick); // schedule first so a draw error can't stop the loop
      // rAF timestamps can be slightly earlier than performance.now() at start.
      this.draw(Math.max(0, now - this.start));
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** Resolves once the current sweep reaches the bottom (so results never cut a sweep short). */
  finish(): Promise<void> {
    if (this.reduced) return Promise.resolve();
    return new Promise((resolve) => {
      this.finishing = resolve;
      setTimeout(resolve, SWEEP_MS + 200); // never block the reveal on the animation
    });
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  private draw(t: number) {
    const { width: W, height: H } = this.canvas;
    const ctx = this.canvas.getContext("2d")!;
    ctx.clearRect(0, 0, W, H);
    if (this.img.complete) ctx.drawImage(this.img, 0, 0, W, H);
    ctx.fillStyle = "rgba(10,10,20,0.35)";
    ctx.fillRect(0, 0, W, H);

    const lw = Math.max(1, W / 700);
    const reveal = this.reduced ? 1 : Math.min(1, t / REVEAL_MS);
    const sweep = this.reduced ? -1 : (t % SWEEP_MS) / SWEEP_MS; // 0..1 down the face
    const box = this.faceBounds();
    const scanY = box.minY + (box.maxY - box.minY) * (sweep * 1.2 - 0.1);

    // Zone pulse.
    if (!this.reduced) {
      const zi = Math.floor(t / 650) % ZONE_SEQUENCE.length;
      const phase = (t % 650) / 650;
      const shape = zoneShape(this.landmarks, ZONE_SEQUENCE[zi]!);
      ctx.save();
      ctx.beginPath();
      for (const ring of [shape.outer, ...shape.holes]) {
        ring.forEach((p, i) => (i ? ctx.lineTo(p.x * W, p.y * H) : ctx.moveTo(p.x * W, p.y * H)));
        ctx.closePath();
      }
      ctx.globalAlpha = 0.28 * Math.sin(Math.PI * phase);
      ctx.fillStyle = this.accent;
      ctx.fill("evenodd");
      ctx.restore();
    }

    // Mesh.
    const visible = Math.floor(this.edges.length * reveal);
    ctx.lineWidth = lw;
    for (let i = 0; i < visible; i++) {
      const e = this.edges[i]!;
      const pa = this.landmarks[e.a]!;
      const pb = this.landmarks[e.b]!;
      const near = this.reduced ? 0 : Math.max(0, 1 - Math.abs(e.y - scanY) / 0.06);
      const fadeIn = Math.min(1, (reveal * this.edges.length - i) / 40);
      ctx.strokeStyle = `rgba(255,255,255,${(0.16 + 0.6 * near) * fadeIn})`;
      ctx.beginPath();
      ctx.moveTo(pa.x * W, pa.y * H);
      ctx.lineTo(pb.x * W, pb.y * H);
      ctx.stroke();
    }

    // Scan line with glow.
    if (!this.reduced && scanY > 0) {
      const y = scanY * H;
      const grad = ctx.createLinearGradient(0, y - H * 0.06, 0, y + H * 0.01);
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(1, hexToRgba(this.accent, 0.35));
      ctx.fillStyle = grad;
      ctx.fillRect(box.minX * W - 20, y - H * 0.06, (box.maxX - box.minX) * W + 40, H * 0.07);
      ctx.strokeStyle = this.accent;
      ctx.lineWidth = lw * 2.5;
      ctx.shadowColor = this.accent;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(box.minX * W - 20, y);
      ctx.lineTo(box.maxX * W + 20, y);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    if (this.finishing && sweep > 0.97) {
      const done = this.finishing;
      this.finishing = null;
      done();
    }
  }

  private bounds?: { minX: number; maxX: number; minY: number; maxY: number };
  private faceBounds() {
    if (!this.bounds) {
      const pts = this.landmarks.slice(0, 468);
      this.bounds = {
        minX: Math.min(...pts.map((p) => p.x)),
        maxX: Math.max(...pts.map((p) => p.x)),
        minY: Math.min(...pts.map((p) => p.y)),
        maxY: Math.max(...pts.map((p) => p.y)),
      };
    }
    return this.bounds;
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(124,58,237,${alpha})`;
  let v = m[1]!;
  if (v.length === 3) v = [...v].map((c) => c + c).join("");
  const n = parseInt(v, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
