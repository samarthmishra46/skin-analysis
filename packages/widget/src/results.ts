/**
 * Results screen: a swipeable photo carousel with one slide per category (Overview first),
 * synced with a scrollable row of graded tabs, a grade line and a recommendation panel.
 */

import type { ConcernFinding, SkinAnalysis } from "@repo/core";
import {
  buildCategoryViews,
  categoryOf,
  gradeFromScore,
  SKIN_TONE_LABELS,
  type CategoryView,
  type Grade,
  type Point,
} from "@repo/core/taxonomy";
import { COPY, SKIN_TYPE_LABELS } from "./copy";
import { h, prefersReducedMotion, s } from "./dom";
import { shapeToSvg } from "./draw";
import { categoryShapes, overviewLayers, type Layer, type OverlayContext } from "./overlays";

export interface ResultsOptions {
  analysis: SkinAnalysis;
  photo: { dataUrl: string; width: number; height: number };
  landmarks: readonly Point[];
  demo: boolean;
  showSkinAge: boolean;
  /** Stable per scan (scatter patterns). */
  seed?: string;
  heading?: string;
  subheading?: string;
  /** Six comma-separated words for Fitzpatrick I–VI (brand override). */
  toneLabels?: string | null;
  /** Show the Download PDF button (default true). */
  pdf?: boolean;
  onDownloadPdf?: () => Promise<void>;
  onTreat: () => void;
  onRetake: () => void;
  onDelete: () => void;
}

export interface Slide {
  key: "overview" | CategoryView["id"];
  label: string;
  view: CategoryView | null;
  layers: Layer[];
}

export const GRADE_CLASS: Record<Grade, string> = { A: "ga", B: "gb", C: "gc", D: "gd" };

export function skinToneLabel(
  fitzpatrick: SkinAnalysis["profile"]["fitzpatrickEstimate"],
  override?: string | null,
): string {
  const words = override?.split(",").map((w) => w.trim());
  const i = ["I", "II", "III", "IV", "V", "VI"].indexOf(fitzpatrick);
  return (words?.length === 6 && words[i]) || SKIN_TONE_LABELS[fitzpatrick];
}

/** Findings that belong to no category (red-flag-only, e.g. "spot worth checking"). */
function uncategorised(a: SkinAnalysis): ConcernFinding[] {
  return a.concerns.filter((f) => categoryOf(f) === null);
}

export function buildSlides(
  a: SkinAnalysis,
  ctx: OverlayContext,
): { slides: Slide[]; views: CategoryView[] } {
  const views = buildCategoryViews(a);
  const slides: Slide[] = [
    {
      key: "overview",
      label: COPY.overviewTab,
      view: null,
      layers: overviewLayers(ctx, views, uncategorised(a)),
    },
    ...views.map((v) => ({
      key: v.id,
      label: v.label,
      view: v,
      layers: [{ category: v.id, shapes: categoryShapes(ctx, v) }],
    })),
  ];
  return { slides, views };
}

/** Overview tips: the first tip of each category that needs attention, worst first. */
export function overviewTips(views: readonly CategoryView[], a: SkinAnalysis): string[] {
  const order = ["D", "C", "B"];
  const needs = views
    .filter((v) => v.grade !== "A")
    .sort((x, y) => order.indexOf(x.grade) - order.indexOf(y.grade));
  const tips = needs.map((v) => v.tips[0]!).filter(Boolean);
  if (tips.length) return [...new Set(tips)].slice(0, 4);
  const clear = views.slice(0, 2).map((v) => v.tips[0]!);
  return [...new Set([...clear, ...a.routineNotes])].slice(0, 4);
}

function slideSvg(o: ResultsOptions, slide: Slide, onPick: (category: string) => void): SVGElement {
  const { width: W, height: H } = o.photo;
  const svg = s("svg", {
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: "xMidYMid meet",
    role: "img",
    "aria-label":
      slide.key === "overview"
        ? COPY.photoAltOverview
        : `${COPY.photoAlt} ${slide.label.toLowerCase()}`,
  });
  svg.append(s("image", { href: o.photo.dataUrl, x: 0, y: 0, width: W, height: H }));
  for (const layer of slide.layers) {
    const g = s("g", { class: "layer", "data-category": layer.category ?? "red_flag" });
    for (const sh of layer.shapes) g.append(shapeToSvg(sh));
    if (slide.key === "overview" && layer.category) {
      const cat = layer.category;
      g.classList.add("pick");
      g.addEventListener("click", () => onPick(cat));
    }
    svg.append(g);
  }
  return svg;
}

export function renderResults(o: ResultsOptions): HTMLElement {
  const a = o.analysis;
  const ctx: OverlayContext = {
    landmarks: o.landmarks,
    width: o.photo.width,
    height: o.photo.height,
    seed: o.seed ?? "scan",
  };
  const { slides, views } = buildSlides(a, ctx);
  const redFlags = a.concerns.filter((c) => c.redFlag);
  const reduced = prefersReducedMotion();
  let active = 0;
  let target: { index: number; until: number } | null = null;

  // ---------------------------------------------------------------- header
  const pdfBtn =
    o.pdf !== false && o.onDownloadPdf
      ? (h("button", { class: "btn outline pdf-btn" }, COPY.downloadPdf) as HTMLButtonElement)
      : null;
  pdfBtn?.addEventListener("click", async () => {
    pdfBtn.disabled = true;
    pdfBtn.textContent = COPY.preparingPdf;
    try {
      await o.onDownloadPdf!();
      pdfBtn.textContent = COPY.downloadPdf;
    } catch {
      pdfBtn.textContent = COPY.pdfFailed;
      setTimeout(() => (pdfBtn.textContent = COPY.downloadPdf), 4000);
    } finally {
      pdfBtn.disabled = false;
    }
  });
  const header = h(
    "div",
    { class: "res-title" },
    h("div", { class: "res-head" }, h("h2", {}, o.heading || COPY.resultsHeading), pdfBtn),
    h("p", { class: "res-sub" }, o.subheading || COPY.resultsSubheading),
  );

  // ---------------------------------------------------------------- carousel
  const track = h("div", { class: "track" });
  slides.forEach((slide, i) => {
    track.append(
      h(
        "div",
        {
          class: "slide",
          role: "group",
          "aria-roledescription": "slide",
          "aria-label": `${i + 1} of ${slides.length}: ${slide.label}`,
          style: `aspect-ratio:${o.photo.width}/${o.photo.height}`,
        },
        slideSvg(o, slide, (cat) => select(slides.findIndex((sl) => sl.key === cat))),
      ),
    );
  });
  const prev = h(
    "button",
    { class: "nav prev", "aria-label": COPY.previous },
    "‹",
  ) as HTMLButtonElement;
  const next = h(
    "button",
    { class: "nav next", "aria-label": COPY.next },
    "›",
  ) as HTMLButtonElement;
  prev.addEventListener("click", () => select(active - 1));
  next.addEventListener("click", () => select(active + 1));

  const tone = skinToneLabel(a.profile.fitzpatrickEstimate, o.toneLabels);
  const facts = [
    SKIN_TYPE_LABELS[a.profile.skinType]?.toLowerCase() ?? a.profile.skinType,
    tone,
    o.showSkinAge && a.profile.skinAgeEstimate
      ? `${COPY.skinAge} ~${a.profile.skinAgeEstimate}`
      : null,
  ].filter(Boolean);
  const scoreBar = h(
    "div",
    { class: "scorebar" },
    h(
      "span",
      { class: `big ${GRADE_CLASS[gradeFromScore(a.profile.overallScore)]}` },
      String(Math.round(a.profile.overallScore)),
    ),
    h("span", { class: "facts" }, `/ 100 · ${facts.join(" · ")}`),
  );
  scoreBar.setAttribute(
    "aria-label",
    `${COPY.overall} ${Math.round(a.profile.overallScore)} out of 100, ${facts.join(", ")}`,
  );
  const viewer = h(
    "div",
    {
      class: "viewer",
      role: "region",
      "aria-roledescription": "carousel",
      "aria-label": COPY.resultsTitle,
    },
    h("div", { class: "track-wrap" }, track, prev, next),
    scoreBar,
  );

  // ---------------------------------------------------------------- detail + tabs
  const detailTitle = h("h3", { class: "detail-title" });
  const detailSub = h("div", { class: "detail-sub" });
  const tabs = slides.map((slide, i) => {
    const grade = slide.view?.grade;
    const b = h(
      "button",
      {
        class: `tab${grade ? ` ${GRADE_CLASS[grade]}` : ""}`,
        role: "tab",
        id: `ss-tab-${slide.key}`,
        "aria-controls": "ss-panel",
        "data-key": slide.key,
      },
      slide.view ? `${slide.label} ${slide.view.grade}` : slide.label,
    ) as HTMLButtonElement;
    b.addEventListener("click", () => select(i));
    return b;
  });
  const tablist = h(
    "div",
    { class: "tablist", role: "tablist", "aria-label": COPY.categories },
    ...tabs,
  );
  tablist.addEventListener("keydown", (e) => {
    const k = (e as KeyboardEvent).key;
    const to =
      k === "ArrowRight"
        ? active + 1
        : k === "ArrowLeft"
          ? active - 1
          : k === "Home"
            ? 0
            : k === "End"
              ? slides.length - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    select(to);
    tabs[Math.max(0, Math.min(slides.length - 1, to))]!.focus();
  });
  const thumb = h("i");
  const indicator = h("div", { class: "tab-indicator", "aria-hidden": "true" }, thumb);
  const syncIndicator = () => {
    const sw = tablist.scrollWidth || 1;
    const cw = tablist.clientWidth || sw;
    thumb.style.width = `${Math.min(100, (cw / sw) * 100)}%`;
    thumb.style.marginLeft = `${(tablist.scrollLeft / sw) * 100}%`;
  };
  tablist.addEventListener("scroll", syncIndicator, { passive: true });

  const panel = h("div", { class: "panel", id: "ss-panel", role: "tabpanel" });

  function renderDetail() {
    const slide = slides[active]!;
    const v = slide.view;
    detailTitle.textContent = v ? v.label : COPY.overviewTab;
    if (v) {
      detailSub.replaceChildren(
        h("span", { class: `grade ${GRADE_CLASS[v.grade]}` }, `${COPY.grade} ${v.grade}`),
        h("span", { class: `word ${GRADE_CLASS[v.grade]}` }, v.word),
      );
    } else {
      detailSub.replaceChildren(h("span", { class: "muted-line" }, COPY.allTogether));
    }
    const observations = v
      ? [...new Set(v.findings.map((f) => f.observation))]
      : a.profile.sensitivity
        ? [COPY.sensitivity]
        : [];
    const tips = v ? v.tips : overviewTips(views, a);
    panel.setAttribute("aria-labelledby", `ss-tab-${slide.key}`);
    const parts: (HTMLElement | null)[] = [
      observations.length
        ? h("ul", { class: "observations" }, ...observations.map((t) => h("li", {}, t)))
        : null,
      h(
        "section",
        { class: "reco" },
        h("h3", {}, COPY.recommendation),
        h("ul", {}, ...tips.map((t) => h("li", {}, t))),
      ),
      !v && a.strengths.length
        ? h(
            "section",
            { class: "doing-well" },
            h("h3", {}, COPY.doingWell),
            h("ul", { class: "bullets strengths" }, ...a.strengths.map((t) => h("li", {}, t))),
          )
        : null,
    ];
    panel.replaceChildren(...parts.filter((p): p is HTMLElement => p !== null));
  }

  function update(scrollTrack: boolean) {
    tabs.forEach((t, i) => {
      t.setAttribute("aria-selected", String(i === active));
      t.tabIndex = i === active ? 0 : -1;
    });
    prev.disabled = active === 0;
    next.disabled = active === slides.length - 1;
    scoreBar.classList.toggle("hidden", active !== 0);
    renderDetail();
    const behavior: ScrollBehavior = reduced ? "auto" : "smooth";
    const tab = tabs[active]!;
    if (typeof tablist.scrollTo === "function")
      tablist.scrollTo({
        left: tab.offsetLeft - (tablist.clientWidth - tab.offsetWidth) / 2,
        behavior,
      });
    if (scrollTrack && typeof track.scrollTo === "function") {
      target = { index: active, until: Date.now() + 900 };
      track.scrollTo({ left: active * track.clientWidth, behavior });
    }
    syncIndicator();
  }

  function select(i: number) {
    const to = Math.max(0, Math.min(slides.length - 1, i));
    if (to === active) return;
    active = to;
    update(true);
  }

  // Swipes: settle on the nearest slide once scrolling stops.
  let settle: ReturnType<typeof setTimeout> | undefined;
  const onSettled = () => {
    const w = track.clientWidth;
    if (!w) return;
    const i = Math.round(track.scrollLeft / w);
    if (target) {
      if (i !== target.index && Date.now() < target.until) {
        // Still settling after a programmatic scroll or resize: look again when it expires,
        // so a real swipe in that window isn't lost.
        settle = setTimeout(onSettled, target.until - Date.now() + 20);
        return;
      }
      target = null;
    }
    if (i !== active && i >= 0 && i < slides.length) {
      active = i;
      update(false);
    }
  };
  track.addEventListener(
    "scroll",
    () => {
      clearTimeout(settle);
      settle = setTimeout(onSettled, 90);
    },
    { passive: true },
  );
  // Keep the current slide in place when the layout width changes (rotation, resize).
  if (typeof ResizeObserver !== "undefined")
    new ResizeObserver(() => {
      // Scroll events caused by the re-layout must not change the slide.
      target = { index: active, until: Date.now() + 500 };
      track.scrollLeft = active * track.clientWidth;
      syncIndicator();
    }).observe(track);

  update(false);

  return h(
    "div",
    { class: "results", style: "display:contents" },
    h(
      "div",
      { class: "body" },
      header,
      o.demo
        ? h(
            "span",
            { class: "badge", style: "justify-self:start;align-self:flex-start" },
            COPY.demoBadge,
          )
        : null,
      redFlags.length
        ? h(
            "div",
            { class: "derm", role: "alert" },
            h("strong", {}, COPY.dermTitle),
            h("p", {}, COPY.dermBody),
          )
        : null,
      viewer,
      h("div", { class: "detail" }, detailTitle, detailSub),
      h("div", { class: "tabs-wrap" }, tablist, indicator),
      panel,
      // A normal button, not pinned: a pinned bar would cover the score under the photo.
      a.concerns.some((c) => !c.redFlag)
        ? h("button", { class: "btn block", onclick: o.onTreat }, COPY.treat)
        : null,
      h("p", { class: "muted" }, COPY.disclaimer),
      h(
        "div",
        { style: "display:flex;gap:8px;justify-content:center" },
        h("button", { class: "link", onclick: o.onRetake }, COPY.retake),
        h("button", { class: "link", onclick: o.onDelete }, COPY.deleteData),
      ),
    ),
  );
}
