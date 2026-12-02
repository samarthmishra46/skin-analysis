/**
 * Annotated results (plan §3 Step D).
 */

import type { ConcernFinding, SkinAnalysis } from "@repo/core";
import {
  CONCERNS,
  concernDisplayName,
  INGREDIENTS,
  RED_FLAG_REASON_LABELS,
  resolveMarkerPoint,
  SKIN_PARAMETERS,
  zoneLabelPoint,
  zoneShape,
  type Point,
  type ZoneId,
} from "@repo/core/taxonomy";
import { COPY, SEVERITY_LABELS, SKIN_TYPE_LABELS } from "./copy";
import { h, s } from "./dom";
import { layoutLabels } from "./layout";

const SEVERITY_COLOUR = { mild: "#84cc16", moderate: "#f59e0b", severe: "#ef4444" } as const;
const RED_FLAG_COLOUR = "#f97316";

export interface ResultsOptions {
  analysis: SkinAnalysis;
  photo: { dataUrl: string; width: number; height: number };
  landmarks: readonly Point[];
  demo: boolean;
  showSkinAge: boolean;
  onTreat: () => void;
  onRetake: () => void;
  onDelete: () => void;
}

export interface Marker {
  concern: ConcernFinding;
  label: string;
  /** Zone outlines (area findings). */
  zones: ZoneId[];
  /** Pin positions (point findings), normalised. */
  pins: Point[];
  anchor: Point;
}

/** Turn findings into on-photo markers using landmark zones (model points only if inside). */
export function buildMarkers(analysis: SkinAnalysis, landmarks: readonly Point[]): Marker[] {
  const markers: Marker[] = [];
  for (const c of analysis.concerns) {
    const zones = c.zones.filter((z) => z !== "full_face");
    if (zones.length === 0) continue; // global concerns appear in the list only
    let pins: Point[] = [];
    if (c.shape === "point") {
      pins = c.points.length
        ? c.points.map((p) => resolveMarkerPoint(landmarks, zones, p).point)
        : zones.map((z) => zoneLabelPoint(landmarks, z));
    }
    const anchor = pins[0] ?? zoneLabelPoint(landmarks, zones[0]!);
    markers.push({
      concern: c,
      label: concernDisplayName(c.concernId),
      zones: c.shape === "area" ? zones : [],
      pins,
      anchor,
    });
  }
  return markers;
}

function ringPath(pts: Point[], W: number, H: number): string {
  return "M" + pts.map((p) => `${(p.x * W).toFixed(1)},${(p.y * H).toFixed(1)}`).join("L") + "Z";
}

function annotatedPhoto(o: ResultsOptions, onSelect: (c: ConcernFinding) => void): HTMLElement {
  const { width: W, height: H } = o.photo;
  const svg = s("svg", {
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: "none",
    role: "group",
    "aria-label": COPY.concerns,
  });
  const markers = buildMarkers(o.analysis, o.landmarks);
  const font = Math.max(13, Math.round(W / 30));
  const labelH = Math.round(font * 1.9);
  const placed = layoutLabels(
    markers.map((m, i) => ({
      id: String(i),
      x: m.anchor.x * W,
      y: m.anchor.y * H,
      width: m.label.length * font * 0.58 + font * 1.6,
    })),
    {
      imageWidth: W,
      imageHeight: H,
      labelHeight: labelH,
      gap: Math.round(font * 0.45),
      margin: Math.round(W * 0.025),
    },
  );

  markers.forEach((m, i) => {
    const colour = m.concern.redFlag ? RED_FLAG_COLOUR : SEVERITY_COLOUR[m.concern.severity];
    const g = s("g", {
      class: "marker",
      tabindex: 0,
      role: "button",
      "aria-label": `${m.label}, ${SEVERITY_LABELS[m.concern.severity]}`,
    });
    for (const z of m.zones) {
      const shape = zoneShape(o.landmarks, z);
      const d = ringPath(shape.outer, W, H) + shape.holes.map((r) => ringPath(r, W, H)).join("");
      g.append(
        s("path", {
          d,
          fill: colour,
          "fill-opacity": 0.22,
          "fill-rule": "evenodd",
          stroke: colour,
          "stroke-width": Math.max(2, W / 320),
          "stroke-opacity": 0.9,
          "stroke-linejoin": "round",
        }),
      );
    }
    for (const p of m.pins) {
      g.append(
        s("circle", {
          cx: p.x * W,
          cy: p.y * H,
          r: Math.max(6, W / 70),
          fill: colour,
          "fill-opacity": 0.35,
          stroke: "#fff",
          "stroke-width": Math.max(2, W / 400),
        }),
      );
      g.append(s("circle", { cx: p.x * W, cy: p.y * H, r: Math.max(2, W / 220), fill: "#fff" }));
    }
    const lbl = placed.find((p) => p.id === String(i));
    if (lbl) {
      const attachX = lbl.side === "left" ? lbl.x + lbl.width : lbl.x;
      g.append(
        s("line", {
          x1: m.anchor.x * W,
          y1: m.anchor.y * H,
          x2: attachX,
          y2: lbl.y + lbl.height / 2,
          stroke: "#fff",
          "stroke-width": Math.max(1.5, W / 500),
          "stroke-opacity": 0.9,
        }),
        s("rect", {
          class: "chip-bg",
          x: lbl.x,
          y: lbl.y,
          width: lbl.width,
          height: lbl.height,
          rx: lbl.height / 2,
          fill: "rgba(255,255,255,0.94)",
        }),
        s("circle", {
          cx: lbl.x + font * 0.75,
          cy: lbl.y + lbl.height / 2,
          r: font * 0.3,
          fill: colour,
        }),
        s(
          "text",
          {
            x: lbl.x + font * 1.3,
            y: lbl.y + lbl.height / 2,
            "font-size": font,
            "font-weight": 600,
            "dominant-baseline": "central",
            fill: "#18181b",
          },
          m.label,
        ),
      );
    }
    const select = () => onSelect(m.concern);
    g.addEventListener("click", select);
    g.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter" || (e as KeyboardEvent).key === " ") {
        e.preventDefault();
        select();
      }
    });
    svg.append(g);
  });

  return h(
    "div",
    { class: "photo", style: `aspect-ratio:${W}/${H}` },
    h("img", { src: o.photo.dataUrl, alt: "Your photo with highlighted areas" }),
    svg,
  );
}

function scoreRing(score: number): SVGElement {
  const r = 36;
  const c = 2 * Math.PI * r;
  return s(
    "svg",
    {
      class: "ring",
      viewBox: "0 0 84 84",
      role: "img",
      "aria-label": `${COPY.overall} ${score} out of 100`,
    },
    s("circle", { cx: 42, cy: 42, r, fill: "none", stroke: "#f4f4f5", "stroke-width": 8 }),
    s("circle", {
      cx: 42,
      cy: 42,
      r,
      fill: "none",
      stroke: "var(--ss-accent)",
      "stroke-width": 8,
      "stroke-linecap": "round",
      "stroke-dasharray": `${(c * score) / 100} ${c}`,
      transform: "rotate(-90 42 42)",
    }),
    s(
      "text",
      { x: 42, y: 46, "text-anchor": "middle", "font-size": 22, fill: "currentColor" },
      String(Math.round(score)),
    ),
  );
}

export function concernCard(
  c: ConcernFinding,
  analysis: SkinAnalysis,
  onClose: () => void,
): HTMLElement {
  const def = CONCERNS[c.concernId];
  const planned = analysis.ingredientPlan
    .filter((p) => p.targetsConcerns.includes(c.concernId))
    .map((p) => p.ingredient);
  const ingredients = [...new Set([...planned, ...def.helpfulIngredients])].slice(0, 5);
  const card = h(
    "div",
    {
      class: "card-sheet",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": concernDisplayName(c.concernId),
    },
    h(
      "div",
      { style: "display:flex;justify-content:space-between;align-items:center;gap:12px" },
      h("h3", {}, concernDisplayName(c.concernId)),
      h("button", { class: "icon-btn", "aria-label": COPY.close, onclick: onClose }, "×"),
    ),
    h(
      "div",
      { class: "chips" },
      h(
        "span",
        { class: `sev ${c.severity}` },
        `${SEVERITY_LABELS[c.severity]} · ${Math.round(c.score)}/100`,
      ),
    ),
    h("p", {}, def.description),
    h("p", { class: "muted" }, c.observation),
    c.redFlag
      ? h(
          "div",
          { class: "derm" },
          h("strong", {}, COPY.dermTitle),
          h("p", {}, c.redFlagReason ? RED_FLAG_REASON_LABELS[c.redFlagReason] : COPY.dermBody),
        )
      : ingredients.length
        ? h(
            "div",
            { style: "display:grid;gap:6px" },
            h("strong", { style: "font-size:14px" }, COPY.helpfulIngredients),
            h(
              "div",
              { class: "chips" },
              ...ingredients.map((i) => h("span", { class: "chip" }, INGREDIENTS[i].name)),
            ),
          )
        : null,
  );
  card.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Escape" && onClose());
  return card;
}

export function renderResults(
  o: ResultsOptions,
  host: { showCard: (el: HTMLElement | null) => void },
): HTMLElement {
  const a = o.analysis;
  const select = (c: ConcernFinding) => host.showCard(concernCard(c, a, () => host.showCard(null)));
  const redFlags = a.concerns.filter((c) => c.redFlag);
  const concerns = [...a.concerns].sort(
    (x, y) => Number(y.redFlag) - Number(x.redFlag) || y.score - x.score,
  );

  const profileBits = [
    `${COPY.skinType}: ${SKIN_TYPE_LABELS[a.profile.skinType] ?? a.profile.skinType}`,
    a.profile.sensitivity ? "Signs of sensitivity" : null,
    o.showSkinAge && a.profile.skinAgeEstimate ? `Skin age: ~${a.profile.skinAgeEstimate}` : null,
  ].filter(Boolean) as string[];

  return h(
    "div",
    { style: "display:contents" },
    h(
      "div",
      { class: "body" },
      o.demo ? h("span", { class: "badge", style: "justify-self:start" }, COPY.demoBadge) : null,
      redFlags.length
        ? h(
            "div",
            { class: "derm", role: "alert" },
            h("strong", {}, COPY.dermTitle),
            h("p", {}, COPY.dermBody),
          )
        : null,
      annotatedPhoto(o, select),
      h(
        "div",
        { class: "summary" },
        scoreRing(a.profile.overallScore),
        h(
          "div",
          { style: "display:grid;gap:4px" },
          h("h3", {}, COPY.overall),
          ...profileBits.map((t) => h("p", { class: "muted", style: "font-size:14px" }, t)),
        ),
      ),
      concerns.length
        ? h(
            "section",
            { style: "display:grid;gap:10px" },
            h("h3", {}, COPY.concerns),
            h(
              "div",
              { class: "concern-list" },
              ...concerns.map((c) =>
                h(
                  "button",
                  { class: "concern-row", onclick: () => select(c) },
                  h("span", {}, concernDisplayName(c.concernId)),
                  c.redFlag
                    ? h("span", { class: "sev severe" }, "See a dermatologist")
                    : h("span", { class: `sev ${c.severity}` }, SEVERITY_LABELS[c.severity]),
                ),
              ),
            ),
          )
        : null,
      h(
        "section",
        { class: "params", "aria-label": "Skin parameters" },
        ...a.parameters.map((p) =>
          h(
            "div",
            { class: "param" },
            h("span", {}, SKIN_PARAMETERS[p.id].label),
            h(
              "div",
              {
                class: "bar",
                role: "meter",
                "aria-valuemin": 0,
                "aria-valuemax": 100,
                "aria-valuenow": p.score,
                "aria-label": SKIN_PARAMETERS[p.id].label,
              },
              h("i", { style: `width:${p.score}%` }),
            ),
            h("span", { class: "muted", style: "text-align:right" }, String(p.score)),
          ),
        ),
      ),
      a.strengths.length
        ? h(
            "section",
            { style: "display:grid;gap:8px" },
            h("h3", {}, COPY.doingWell),
            h("ul", { class: "bullets strengths" }, ...a.strengths.map((t) => h("li", {}, t))),
          )
        : null,
      h("p", { class: "muted" }, COPY.disclaimer),
      h(
        "div",
        { style: "display:flex;gap:8px;justify-content:center" },
        h("button", { class: "link", onclick: o.onRetake }, COPY.retake),
        h("button", { class: "link", onclick: o.onDelete }, COPY.deleteData),
      ),
    ),
    a.concerns.some((c) => !c.redFlag)
      ? h(
          "div",
          { class: "sticky" },
          h("button", { class: "btn block", onclick: o.onTreat }, COPY.treat),
        )
      : null,
  );
}
