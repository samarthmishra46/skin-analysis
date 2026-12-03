/**
 * "Download PDF": builds the results report in the browser (the photo never leaves the device
 * for this). Page 1: overview image, score, skin type/tone, grade table, recommendations.
 * Then one image + grade + tips per category (4 per page), then the product routine.
 */

import type { RecommendationResult, SkinAnalysis, Tier } from "@repo/core";
import { gradeFromScore, type CategoryView, type Grade, type Point } from "@repo/core/taxonomy";
import { COPY, SKIN_TYPE_LABELS } from "./copy";
import { formatPrice } from "./dom";
import { drawShapes } from "./draw";
import type { OverlayContext } from "./overlays";
import { A4, PdfDoc, textWidth, wrapText, type Rgb } from "./pdf";
import { buildSlides, overviewTips, skinToneLabel, type Slide } from "./results";

export interface ReportInput {
  analysis: SkinAnalysis;
  photo: { dataUrl: string; width: number; height: number };
  landmarks: readonly Point[];
  seed: string;
  heading?: string | null;
  toneLabels?: string | null;
  showSkinAge: boolean;
  demo: boolean;
  recommendations: RecommendationResult | null;
  /** Routine tiers the brand shows (same filter as the on-screen routine); default all. */
  tiers?: Tier[];
  date?: Date;
}

const GRADE_RGB: Record<Grade, Rgb> = {
  A: [21, 128, 61],
  B: [161, 98, 7],
  C: [194, 65, 12],
  D: [185, 28, 28],
};
const INK: Rgb = [24, 24, 27];
const MUTED: Rgb = [113, 113, 122];
const LINE: Rgb = [228, 228, 231];
const M = 40; // page margin
const CW = A4.width - M * 2;

/** Fit an image of aspect w/h into a box, centred horizontally. */
function fit(aspect: number, maxW: number, maxH: number) {
  let w = maxW;
  let h = w / aspect;
  if (h > maxH) {
    h = maxH;
    w = h * aspect;
  }
  return { w, h };
}

function paragraph(
  doc: PdfDoc,
  lines: string[],
  x: number,
  top: number,
  size: number,
  color: Rgb = INK,
  maxLines = Infinity,
): number {
  const lh = size * 1.4;
  lines.slice(0, maxLines).forEach((l, i) => doc.text(l, x, top + i * lh, size, { color }));
  return top + Math.min(lines.length, maxLines) * lh;
}

function bullets(
  doc: PdfDoc,
  items: readonly string[],
  x: number,
  top: number,
  width: number,
  size: number,
  maxBottom = Infinity,
): number {
  let y = top;
  for (const item of items) {
    const lines = wrapText(item, size, width - 12);
    const room = Math.floor((maxBottom - y) / (size * 1.4));
    if (room <= 0) break;
    doc.text("•", x, y, size, { color: INK });
    y = paragraph(doc, lines, x + 12, y, size, INK, room) + size * 0.35;
  }
  return y;
}

function footer(doc: PdfDoc, page: number) {
  doc.line(M, A4.height - 36, A4.width - M, A4.height - 36, LINE, 0.6);
  doc.text(COPY.disclaimer, M, A4.height - 30, 8, { color: MUTED });
  doc.text(String(page), A4.width - M - 8, A4.height - 30, 8, { color: MUTED });
}

/**
 * Lay out the report. `images[i]` is the PDF image handle for `slides[i]` (0 = overview).
 * Pure apart from the doc it writes into, so it can be tested without a browser.
 */
export function layoutReport(
  doc: PdfDoc,
  input: ReportInput,
  slides: Slide[],
  views: CategoryView[],
  images: number[],
): void {
  const a = input.analysis;
  const aspect = input.photo.width / input.photo.height;
  let page = 1;

  // ---------------------------------------------------------------- page 1
  doc.text(input.heading || COPY.reportTitle, M, M, 22, { bold: true });
  const date = (input.date ?? new Date()).toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  doc.text(date + (input.demo ? ` · ${COPY.demoBadge}` : ""), M, M + 30, 10, { color: MUTED });

  const img = fit(aspect, 250, 330);
  const top = M + 54;
  doc.image(images[0]!, M, top, img.w, img.h);

  const rx = M + 250 + 22;
  let ry = top;
  doc.text(COPY.overall.toUpperCase(), rx, ry, 9, { color: MUTED, bold: true });
  ry += 16;
  const scoreText = String(Math.round(a.profile.overallScore));
  doc.text(scoreText, rx, ry, 34, {
    bold: true,
    color: GRADE_RGB[gradeFromScore(a.profile.overallScore)],
  });
  doc.text("/ 100", rx + textWidth(scoreText, 34, true) + 6, ry + 14, 13, { color: MUTED });
  ry += 46;
  const facts = [
    `${COPY.skinType}: ${SKIN_TYPE_LABELS[a.profile.skinType] ?? a.profile.skinType}`,
    `Skin tone: ${skinToneLabel(a.profile.fitzpatrickEstimate, input.toneLabels)}`,
    input.showSkinAge && a.profile.skinAgeEstimate
      ? `Skin age: ~${a.profile.skinAgeEstimate}`
      : null,
  ].filter((f): f is string => !!f);
  for (const f of facts) {
    doc.text(f, rx, ry, 11);
    ry += 16;
  }
  ry += 8;
  doc.line(rx, ry, A4.width - M, ry, LINE, 0.6);
  ry += 8;
  for (const v of views) {
    doc.text(v.label, rx, ry, 10.5);
    doc.text(`${COPY.grade} ${v.grade}`, rx + 120, ry, 10.5, {
      bold: true,
      color: GRADE_RGB[v.grade],
    });
    doc.text(v.word, rx + 178, ry, 10.5, { color: GRADE_RGB[v.grade] });
    ry += 17;
  }

  let y = Math.max(top + img.h, ry) + 22;
  const redFlags = a.concerns.filter((c) => c.redFlag);
  if (redFlags.length) {
    const lines = wrapText(COPY.dermBody, 10, CW - 24);
    const h = 30 + lines.length * 14;
    doc.rect(M, y, CW, h, { fill: [255, 247, 237], stroke: [254, 215, 170], lineWidth: 0.8 });
    doc.text(COPY.dermTitle, M + 12, y + 10, 11, { bold: true });
    paragraph(doc, lines, M + 12, y + 26, 10);
    y += h + 16;
  }
  doc.rect(M, y, 3, 14, { fill: [20, 184, 166] });
  doc.text(COPY.recommendation, M + 10, y, 14, { bold: true });
  y = bullets(doc, overviewTips(views, a), M + 10, y + 22, CW - 10, 10.5, A4.height - 120) + 8;
  if (a.strengths.length && y < A4.height - 120) {
    doc.text(COPY.doingWell, M + 10, y, 12, { bold: true });
    bullets(doc, a.strengths, M + 10, y + 18, CW - 10, 10.5, A4.height - 50);
  }
  footer(doc, page);

  // ---------------------------------------------------------------- category pages (2 × 2)
  const colW = (CW - 20) / 2;
  const rowH = (A4.height - M - 50) / 2;
  slides.slice(1).forEach((slide, i) => {
    if (i % 4 === 0) {
      doc.addPage();
      page++;
      footer(doc, page);
    }
    const v = slide.view!;
    const col = i % 2;
    const row = Math.floor(i / 2) % 2;
    const x = M + col * (colW + 20);
    const cellTop = M + row * rowH;
    const im = fit(aspect, colW, rowH * 0.6);
    doc.rect(x, cellTop, colW, im.h, { fill: [17, 24, 39] });
    doc.image(images[i + 1]!, x + (colW - im.w) / 2, cellTop, im.w, im.h);
    let cy = cellTop + im.h + 10;
    doc.text(v.label, x, cy, 13, { bold: true });
    const gx = x + Math.min(colW - 110, textWidth(v.label, 13, true) + 10);
    doc.text(`${COPY.grade} ${v.grade}`, gx, cy + 1.5, 10.5, {
      bold: true,
      color: GRADE_RGB[v.grade],
    });
    doc.text(v.word, gx + 56, cy + 1.5, 10.5, { color: GRADE_RGB[v.grade] });
    cy += 20;
    const bottom = cellTop + rowH - 14;
    const obs = [...new Set(v.findings.map((f) => f.observation))].join(" ");
    if (obs) cy = paragraph(doc, wrapText(obs, 9, colW), x, cy, 9, MUTED, 3) + 4;
    bullets(doc, v.tips, x, cy, colW, 9.5, bottom);
  });

  // ---------------------------------------------------------------- routine
  const products = (input.recommendations?.products ?? []).filter(
    (p) => !input.tiers || input.tiers.includes(p.tier),
  );
  if (products.length) {
    doc.addPage();
    page++;
    footer(doc, page);
    let py = M;
    doc.text(COPY.reportRoutine, M, py, 18, { bold: true });
    py += 32;
    for (const time of ["AM", "PM"] as const) {
      const list = products.filter((p) => p.timeOfDay === time || p.timeOfDay === "both");
      if (!list.length) continue;
      doc.text(time === "AM" ? "Morning" : "Evening", M, py, 12, { bold: true, color: MUTED });
      py += 20;
      for (const p of list) {
        if (py > A4.height - 90) break;
        const price = formatPrice(p.priceMinor, p.currency);
        doc.text(p.title, M, py, 11, { bold: true });
        if (price) doc.text(price, A4.width - M - 70, py, 11);
        py =
          paragraph(
            doc,
            wrapText(p.howToUse || p.reason, 9.5, CW - 90),
            M,
            py + 15,
            9.5,
            MUTED,
            2,
          ) + 10;
      }
      py += 8;
    }
  }
}

// -------------------------------------------------------------------- browser side

async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  if (typeof img.decode === "function") await img.decode();
  else await new Promise((res, rej) => ((img.onload = res), (img.onerror = rej)));
  return img;
}

async function canvasJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
  if (blob) return new Uint8Array(await blob.arrayBuffer());
  const b64 = canvas.toDataURL("image/jpeg", 0.82).split(",")[1] ?? "";
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Render every slide (photo + overlays) and lay out the PDF. */
export async function buildReport(input: ReportInput, font: string): Promise<Blob> {
  const { width: W, height: H } = input.photo;
  const ctx: OverlayContext = { landmarks: input.landmarks, width: W, height: H, seed: input.seed };
  const { slides, views } = buildSlides(input.analysis, ctx);
  const img = await loadImage(input.photo.dataUrl);
  const scale = Math.min(1, 720 / W);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const g = canvas.getContext("2d");
  if (!g) throw new Error(COPY.pdfFailed);
  const doc = new PdfDoc();
  const handles: number[] = [];
  for (const slide of slides) {
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.drawImage(img, 0, 0, W, H);
    drawShapes(
      g,
      slide.layers.flatMap((l) => l.shapes),
      font,
    );
    handles.push(
      doc.addJpeg({ bytes: await canvasJpeg(canvas), width: canvas.width, height: canvas.height }),
    );
  }
  layoutReport(doc, input, slides, views, handles);
  return new Blob([doc.toBytes() as BlobPart], { type: "application/pdf" });
}

/** Save the PDF: share sheet on iOS (downloads are awkward there), else a download link. */
export async function saveFile(blob: Blob, filename: string): Promise<void> {
  const ios =
    /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios && typeof File !== "undefined" && navigator.canShare) {
    const file = new File([blob], filename, { type: "application/pdf" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function reportFilename(date = new Date()): string {
  const d = date.toISOString().slice(0, 10);
  return `skin-analysis-${d}.pdf`;
}
