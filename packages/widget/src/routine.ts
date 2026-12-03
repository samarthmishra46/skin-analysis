/**
 * Recommendations view (plan §3 Step E): tiered products, AM/PM routine, add to cart.
 */

import type { RecommendationResult, RecommendedProduct, Tier } from "@repo/core";
import { concernDisplayName, INGREDIENTS, ROUTINE_GROUP } from "@repo/core/taxonomy";
import { COPY } from "./copy";
import { formatPrice, h } from "./dom";

const TIER_LABELS: Record<Tier, { title: string; sub: string }> = {
  core: { title: "Core routine", sub: "The most important products for your top concerns" },
  supporting: { title: "Supporting", sub: "Boost results and support your skin barrier" },
  optional: { title: "Optional extras", sub: "Nice to have" },
};
const GROUP_ORDER = ["cleanse", "treat", "moisturise", "protect", "extra"] as const;
const GROUP_LABEL = {
  cleanse: "Cleanse",
  treat: "Treat",
  moisturise: "Moisturise",
  protect: "Protect",
  extra: "Extra",
};

export interface RoutineOptions {
  result: RecommendationResult;
  tiers: Tier[];
  onAdd: (products: RecommendedProduct[]) => Promise<void>;
}

function productCard(
  p: RecommendedProduct,
  onAdd: RoutineOptions["onAdd"],
  rank: number,
): HTMLElement {
  const btn = h(
    "button",
    { class: "btn", style: "padding:8px 14px;min-height:36px;font-size:13px" },
    COPY.addToCart,
  ) as HTMLButtonElement;
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      await onAdd([p]);
      btn.textContent = COPY.added;
    } catch {
      btn.disabled = false;
    }
  });
  const title = p.url
    ? h(
        "a",
        {
          href: p.url,
          target: "_blank",
          rel: "noopener",
          class: "title",
          style: "color:inherit;text-decoration:none",
        },
        p.title,
      )
    : h("span", { class: "title" }, p.title);
  return h(
    "article",
    { class: "product", "data-rank": rank },
    h(
      "span",
      { class: `rank${rank === 1 ? " best" : ""}`, "aria-label": `Priority ${rank}` },
      rank === 1 ? `#1 ${COPY.bestMatch}` : `#${rank}`,
    ),
    p.imageUrl
      ? h("img", { src: p.imageUrl, alt: "", loading: "lazy" })
      : h("div", { style: "width:76px;height:76px;border-radius:10px;background:var(--ss-soft)" }),
    h(
      "div",
      { class: "meta" },
      title,
      h(
        "div",
        { class: "chips" },
        ...p.addressesConcerns
          .slice(0, 3)
          .map((c) => h("span", { class: "chip" }, concernDisplayName(c))),
      ),
      h("p", { class: "muted" }, p.reason),
      h(
        "div",
        { class: "row" },
        h("span", { class: "tod" }, p.timeOfDay === "both" ? "AM + PM" : p.timeOfDay),
        h("span", { class: "price" }, formatPrice(p.priceMinor, p.currency)),
      ),
      h(
        "div",
        { class: "row" },
        h("span", { class: "muted", style: "font-size:12px" }, p.howToUse),
        btn,
      ),
    ),
  );
}

function routineList(products: RecommendedProduct[], time: "AM" | "PM"): HTMLElement {
  const steps = products
    .filter((p) => p.timeOfDay === time || p.timeOfDay === "both")
    .sort(
      (a, b) =>
        GROUP_ORDER.indexOf(ROUTINE_GROUP[a.step]) - GROUP_ORDER.indexOf(ROUTINE_GROUP[b.step]),
    );
  if (!steps.length) return h("p", { class: "muted" }, "No products for this time of day.");
  return h(
    "div",
    { class: "routine" },
    ...steps.map((p) =>
      h(
        "div",
        { class: "routine-step" },
        h(
          "div",
          {},
          h("strong", {}, `${GROUP_LABEL[ROUTINE_GROUP[p.step]]}: `),
          p.title,
          h("div", { class: "muted" }, p.howToUse),
        ),
      ),
    ),
  );
}

export function renderRoutine(o: RoutineOptions): HTMLElement {
  // Priority order = display order: tiers (core first), then the ranker's order within a tier.
  const products = o.tiers.flatMap((tier) =>
    o.result.products.filter((p) => p.tier === tier && o.tiers.includes(p.tier)),
  );
  const rankOf = new Map(products.map((p, i) => [p, i + 1]));
  const targets = [...new Set(products.flatMap((p) => p.addressesConcerns))]
    .slice(0, 4)
    .map((c) => concernDisplayName(c).toLowerCase());
  const productsPane = h(
    "div",
    { style: "display:grid;gap:18px" },
    targets.length
      ? h(
          "p",
          { class: "picked-for" },
          `${COPY.pickedFor} ${targets.join(", ")}. ${COPY.priorityHint}`,
        )
      : null,
    ...o.tiers
      .map((tier) => {
        const items = products.filter((p) => p.tier === tier);
        if (!items.length) return null;
        return h(
          "section",
          { class: "tier" },
          h(
            "div",
            {},
            h("h3", {}, TIER_LABELS[tier].title),
            h("p", { class: "muted" }, TIER_LABELS[tier].sub),
          ),
          ...items.map((p) => productCard(p, o.onAdd, rankOf.get(p)!)),
        );
      })
      .filter((x): x is HTMLElement => x !== null),
  );
  let time: "AM" | "PM" = "AM";
  const routinePane = h("div", { style: "display:grid;gap:12px" });
  const timeTabs = h("div", { class: "tabs", role: "tablist" });
  const drawRoutine = () => {
    timeTabs.replaceChildren(
      ...(["AM", "PM"] as const).map((t) =>
        h(
          "button",
          {
            role: "tab",
            "aria-selected": String(t === time),
            onclick: () => ((time = t), drawRoutine()),
          },
          t === "AM" ? "Morning" : "Night",
        ),
      ),
    );
    routinePane.replaceChildren(timeTabs, routineList(products, time));
  };
  drawRoutine();

  let tab: "products" | "routine" = "products";
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const pane = h("div");
  const draw = () => {
    tabs.replaceChildren(
      h(
        "button",
        {
          role: "tab",
          "aria-selected": String(tab === "products"),
          onclick: () => ((tab = "products"), draw()),
        },
        "Products",
      ),
      h(
        "button",
        {
          role: "tab",
          "aria-selected": String(tab === "routine"),
          onclick: () => ((tab = "routine"), draw()),
        },
        "Routine",
      ),
    );
    pane.replaceChildren(tab === "products" ? productsPane : routinePane);
  };
  draw();

  const missing = o.result.missing.length
    ? h(
        "section",
        { class: "warn", style: "display:grid;gap:6px" },
        h("strong", {}, products.length ? "Also look for" : COPY.noProducts),
        ...o.result.missing.map((m) =>
          h(
            "p",
            {},
            `${concernDisplayName(m.concernId)}: ${m.ingredients.map((i) => INGREDIENTS[i].name).join(", ")}`,
          ),
        ),
      )
    : null;

  const addAll = h(
    "button",
    { class: "btn block" },
    `${COPY.addAll} (${products.length})`,
  ) as HTMLButtonElement;
  addAll.addEventListener("click", async () => {
    addAll.disabled = true;
    try {
      await o.onAdd(products);
      addAll.textContent = COPY.added;
    } catch {
      addAll.disabled = false;
    }
  });

  return h(
    "div",
    { style: "display:contents" },
    h(
      "div",
      { class: "body" },
      h("h2", {}, COPY.routineTitle),
      products.length ? tabs : null,
      products.length ? pane : null,
      missing,
      ...o.result.notes.map((n) => h("p", { class: "muted" }, n)),
    ),
    products.length ? h("div", { class: "sticky" }, addAll) : null,
  );
}
