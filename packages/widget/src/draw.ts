/** Draw overlay shapes as SVG (results screen) or onto a 2D canvas (PDF report). */

import { s } from "./dom";
import type { Shape } from "./overlays";

const f1 = (n: number) => n.toFixed(1);

function ringsPath(rings: { x: number; y: number }[][]): string {
  return rings.map((r) => "M" + r.map((p) => `${f1(p.x)},${f1(p.y)}`).join("L") + "Z").join("");
}

function labelBox(sh: Extract<Shape, { t: "label" }>) {
  const w = sh.text.length * sh.size * 0.62 + sh.size * 1.4;
  const h = sh.size * 1.7;
  return { x: sh.x - w / 2, y: sh.y - h / 2, w, h };
}

export function shapeToSvg(sh: Shape): SVGElement {
  switch (sh.t) {
    case "poly":
      return s("path", {
        d: ringsPath(sh.rings),
        "fill-rule": "evenodd",
        fill: sh.fill ?? "none",
        "fill-opacity": sh.fillOpacity ?? 1,
        stroke: sh.stroke ?? "none",
        "stroke-width": sh.width ?? 0,
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
        ...(sh.dash ? { "stroke-dasharray": sh.dash.map(f1).join(" ") } : {}),
      });
    case "rect":
      return s("rect", {
        x: f1(sh.x),
        y: f1(sh.y),
        width: f1(sh.w),
        height: f1(sh.h),
        fill: sh.fill ?? "none",
        "fill-opacity": sh.fillOpacity ?? 1,
        stroke: sh.stroke,
        "stroke-width": sh.width,
      });
    case "ellipse":
      return s("ellipse", {
        cx: f1(sh.cx),
        cy: f1(sh.cy),
        rx: f1(sh.rx),
        ry: f1(sh.ry),
        fill: "none",
        stroke: sh.stroke,
        "stroke-width": sh.width,
        "stroke-linecap": "round",
        ...(sh.dash ? { "stroke-dasharray": sh.dash.map(f1).join(" ") } : {}),
      });
    case "dot":
      return s("circle", {
        cx: f1(sh.x),
        cy: f1(sh.y),
        r: f1(sh.r),
        fill: sh.fill,
        ...(sh.stroke ? { stroke: sh.stroke, "stroke-width": sh.width ?? 1 } : {}),
      });
    case "label": {
      const b = labelBox(sh);
      return s(
        "g",
        { class: "zone-label" },
        s("rect", {
          x: f1(b.x),
          y: f1(b.y),
          width: f1(b.w),
          height: f1(b.h),
          rx: f1(b.h / 2),
          fill: "rgba(17,17,17,0.74)",
          stroke: "rgba(255,255,255,0.85)",
          "stroke-width": Math.max(1, sh.size * 0.08),
        }),
        s(
          "text",
          {
            x: f1(sh.x),
            y: f1(sh.y),
            "font-size": f1(sh.size),
            "font-weight": 700,
            "text-anchor": "middle",
            "dominant-baseline": "central",
            fill: "#fff",
            "letter-spacing": "0.04em",
          },
          sh.text,
        ),
      );
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draw shapes onto a canvas whose pixel grid matches the image the shapes were built for. */
export function drawShapes(ctx: CanvasRenderingContext2D, shapes: readonly Shape[], font: string) {
  for (const sh of shapes) {
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    switch (sh.t) {
      case "poly": {
        ctx.beginPath();
        for (const r of sh.rings) {
          r.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
        }
        if (sh.fill) {
          ctx.globalAlpha = sh.fillOpacity ?? 1;
          ctx.fillStyle = sh.fill;
          ctx.fill("evenodd");
          ctx.globalAlpha = 1;
        }
        if (sh.stroke && sh.width) {
          ctx.setLineDash(sh.dash ?? []);
          ctx.strokeStyle = sh.stroke;
          ctx.lineWidth = sh.width;
          ctx.stroke();
        }
        break;
      }
      case "rect":
        if (sh.fill) {
          ctx.globalAlpha = sh.fillOpacity ?? 1;
          ctx.fillStyle = sh.fill;
          ctx.fillRect(sh.x, sh.y, sh.w, sh.h);
          ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = sh.stroke;
        ctx.lineWidth = sh.width;
        ctx.strokeRect(sh.x, sh.y, sh.w, sh.h);
        break;
      case "ellipse":
        ctx.beginPath();
        ctx.ellipse(sh.cx, sh.cy, sh.rx, sh.ry, 0, 0, Math.PI * 2);
        ctx.setLineDash(sh.dash ?? []);
        ctx.strokeStyle = sh.stroke;
        ctx.lineWidth = sh.width;
        ctx.stroke();
        break;
      case "dot":
        ctx.beginPath();
        ctx.arc(sh.x, sh.y, sh.r, 0, Math.PI * 2);
        if (sh.fill !== "none") {
          ctx.fillStyle = sh.fill;
          ctx.fill();
        }
        if (sh.stroke) {
          ctx.strokeStyle = sh.stroke;
          ctx.lineWidth = sh.width ?? 1;
          ctx.stroke();
        }
        break;
      case "label": {
        const b = labelBox(sh);
        roundRect(ctx, b.x, b.y, b.w, b.h, b.h / 2);
        ctx.fillStyle = "rgba(17,17,17,0.74)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.lineWidth = Math.max(1, sh.size * 0.08);
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = `700 ${sh.size}px ${font}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(sh.text, sh.x, sh.y);
        break;
      }
    }
    ctx.restore();
  }
}
