/**
 * <skin-scan> custom element.
 *
 * Attributes
 *   publishable-key (or key, or data-key on the <script> tag) publishable key
 *   api-base       API root, default `<script origin>/api/v1`
 *   shop           Shopify shop domain → proxy mode via /apps/skinscan/api/v1, cart via /cart/add.js
 *   layout         "modal" (default: launcher button opens a dialog) | "inline"
 *   floating       "right" | "left": fixed launcher (Shopify app embed)
 *   heading, subheading, button-text, accent-color, show-skin-age ("true"/"false"), tiers ("core,supporting,optional")
 *   pdf            "off" hides the results "Download PDF" button
 *   tone-labels    six comma-separated skin-tone words for Fitzpatrick I–VI (default Fair…Deep)
 *   assets-base    self-hosted MediaPipe assets
 *   privacy-url    link to the full privacy notice (default: <script origin>/privacy in direct mode)
 *   turnstile-sitekey  Cloudflare Turnstile site key (hosted page bot protection)
 *   dev-fake-face  localhost only: use a placeholder mesh when no face is found (QA with any image)
 *
 * Events (bubbling, composed): skinscan:open, skinscan:close, skinscan:consent,
 *   skinscan:scan-complete {scanId, result}, skinscan:recommendations {scanId, result},
 *   skinscan:add-to-cart {scanId, items}, skinscan:report-download {scanId}
 */

import type { RecommendationResult, RecommendedProduct, SkinAnalysis, Tier } from "@repo/core";
import { Api, ApiError, getAnonId, type PublicScan } from "./api";
import { CameraCapture, CaptureError, fromUpload, type CapturedPhoto } from "./capture";
import { COPY, NOTICE_VERSION } from "./copy";
import { h } from "./dom";
import {
  loadLandmarker,
  mediaPipeAssets,
  ScannerUnavailableError,
  type Landmarker,
} from "./mediapipe";
import { progressWidth, SCAN_STAGES } from "./progress";
import { buildReport, reportFilename, saveFile } from "./report";
import { renderResults } from "./results";
import { renderRoutine } from "./routine";
import { ScanAnimation } from "./scan-animation";
import { STYLES } from "./styles";

type View =
  "closed" | "intro" | "consent" | "capture" | "scanning" | "results" | "routine" | "error";

const SCRIPT_SRC =
  typeof document !== "undefined"
    ? ((document.currentScript as HTMLScriptElement | null)?.src ?? "")
    : "";
const SCRIPT_KEY =
  typeof document !== "undefined"
    ? ((document.currentScript as HTMLScriptElement | null)?.dataset.key ?? "")
    : "";

export class SkinScanElement extends HTMLElement {
  static observedAttributes = [
    "accent-color",
    "heading",
    "subheading",
    "button-text",
    "layout",
    "floating",
  ];

  private root: ShadowRoot;
  private view: View = "closed";
  private container!: HTMLElement;
  private sheet: HTMLElement | null = null;
  private api!: Api;
  private consentId: string | null = null;
  private photo: CapturedPhoto | null = null;
  private scan: PublicScan | null = null;
  private recommendations: RecommendationResult | null = null;
  /** In-flight routine request (shared by the prefetch, the routine view and the PDF). */
  private recsPromise: Promise<RecommendationResult> | null = null;
  private recsError: string | null = null;
  private camera: CameraCapture | null = null;
  private animation: ScanAnimation | null = null;
  private abort: AbortController | null = null;
  private lastFocus: Element | null = null;

  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
  }

  connectedCallback() {
    this.root.innerHTML = "";
    this.root.append(h("style", {}, STYLES));
    this.container = h("div");
    this.root.append(this.container);
    this.applyAccent();
    this.api = new Api(this.transport(), getAnonId());
    this.view = this.isInline ? "intro" : "closed";
    this.render();
  }

  disconnectedCallback() {
    this.cleanup();
  }

  attributeChangedCallback() {
    if (this.container) {
      this.applyAccent();
      this.render();
    }
  }

  /** Public API: open the scanner programmatically. */
  open() {
    this.lastFocus = document.activeElement;
    this.go("consent");
    this.emit("skinscan:open", {});
  }

  close() {
    this.cleanup();
    this.go(this.isInline ? "intro" : "closed");
    this.emit("skinscan:close", {});
    (this.lastFocus as HTMLElement | null)?.focus?.();
  }

  // ------------------------------------------------------------------ config

  private get isInline() {
    return this.getAttribute("layout") === "inline";
  }
  private get shop() {
    return this.getAttribute("shop");
  }
  private get accent() {
    return this.getAttribute("accent-color") || "#7c3aed";
  }
  private get tiers(): Tier[] {
    const raw = (this.getAttribute("tiers") || "core,supporting,optional")
      .split(",")
      .map((t) => t.trim());
    return raw.filter((t): t is Tier => t === "core" || t === "supporting" || t === "optional");
  }
  private get showSkinAge() {
    return this.getAttribute("show-skin-age") !== "false";
  }
  private get devFakeFace() {
    return (
      this.hasAttribute("dev-fake-face") && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
    );
  }

  /** MediaPipe sources: explicit attribute, then our own origin (direct mode), then the public CDN. */
  private mediaPipeSources() {
    const attr = this.getAttribute("assets-base");
    const sources = [];
    if (attr) sources.push(mediaPipeAssets(attr));
    if (!this.shop && SCRIPT_SRC)
      sources.push(mediaPipeAssets(`${new URL(SCRIPT_SRC, location.href).origin}/mediapipe`));
    sources.push(mediaPipeAssets(null));
    return sources;
  }

  private transport() {
    if (this.shop)
      return {
        mode: "proxy" as const,
        baseUrl: this.getAttribute("api-base") || "/apps/skinscan/api/v1",
      };
    const origin = SCRIPT_SRC ? new URL(SCRIPT_SRC, location.href).origin : location.origin;
    return {
      mode: "direct" as const,
      baseUrl: (this.getAttribute("api-base") || `${origin}/api/v1`).replace(/\/+$/, ""),
      publishableKey:
        this.getAttribute("publishable-key") || this.getAttribute("key") || SCRIPT_KEY || undefined,
    };
  }

  private applyAccent() {
    this.style.setProperty("--ss-accent", this.accent);
  }

  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  // ------------------------------------------------------------------ rendering

  private go(view: View) {
    this.view = view;
    this.render();
  }

  private cleanup() {
    this.camera?.stop();
    this.camera = null;
    this.animation?.stop();
    this.animation = null;
    this.abort?.abort();
    this.abort = null;
  }

  private render() {
    if (this.view === "closed") {
      const floating = this.getAttribute("floating");
      this.container.replaceChildren(
        h(
          "button",
          {
            class: `launcher${floating ? ` floating${floating === "left" ? " left" : ""}` : ""}`,
            onclick: () => this.open(),
          },
          this.getAttribute("button-text") || COPY.start,
        ),
      );
      this.sheet = null;
      return;
    }
    if (this.view === "intro") {
      this.container.replaceChildren(
        h(
          "div",
          { class: "inline-card", style: "display:grid;gap:12px" },
          h("h2", {}, this.getAttribute("heading") || COPY.heading),
          h(
            "p",
            { class: "muted", style: "font-size:15px" },
            this.getAttribute("subheading") || COPY.subheading,
          ),
          h(
            "button",
            { class: "btn", onclick: () => this.open(), style: "justify-self:start" },
            this.getAttribute("button-text") || COPY.start,
          ),
        ),
      );
      return;
    }

    const content = this.renderView();
    const titles: Partial<Record<View, string>> = {
      consent: COPY.consentTitle,
      capture: COPY.cameraTitle,
      scanning: COPY.analysing,
      results: COPY.resultsTitle,
      routine: COPY.routineTitle,
    };
    const sheet = h(
      "div",
      {
        class: "sheet",
        role: "dialog",
        "aria-modal": String(!this.isInline),
        "aria-label": titles[this.view] ?? COPY.heading,
      },
      h(
        "div",
        { class: "topbar" },
        this.view === "routine"
          ? h("button", { class: "btn ghost", onclick: () => this.go("results") }, "← Results")
          : h(
              "span",
              { class: "title" },
              this.view === "results" ? "" : this.getAttribute("heading") || COPY.heading,
            ),
        h(
          "button",
          { class: "icon-btn", "aria-label": COPY.close, onclick: () => this.close() },
          "×",
        ),
      ),
      content,
    );
    sheet.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Escape" && !this.isInline) this.close();
    });
    this.sheet = sheet;
    this.container.replaceChildren(
      this.isInline
        ? h("div", { class: "inline" }, sheet)
        : h(
            "div",
            {
              class: "overlay",
              onclick: (e: Event) => e.target === e.currentTarget && this.close(),
            },
            sheet,
          ),
    );
    sheet.scrollTop = 0;
    queueMicrotask(() =>
      (sheet.querySelector("button, input") as HTMLElement | null)?.focus({ preventScroll: true }),
    );
  }

  private renderView(): HTMLElement {
    switch (this.view) {
      case "consent":
        return this.consentView();
      case "capture":
        return this.captureView();
      case "scanning":
        return this.scanningView();
      case "results":
        return renderResults({
          analysis: this.scan!.result as SkinAnalysis,
          photo: this.photo!,
          landmarks: this.photo!.landmarks,
          demo: this.scan!.demo,
          showSkinAge: this.showSkinAge,
          seed: this.scan!.id,
          heading: this.getAttribute("heading") || undefined,
          subheading: this.getAttribute("subheading") || undefined,
          toneLabels: this.getAttribute("tone-labels"),
          pdf: !/^(off|false|0)$/i.test(this.getAttribute("pdf") ?? ""),
          onDownloadPdf: () => this.downloadReport(),
          onTreat: () => void this.showRoutine(),
          onRetake: () => this.go("capture"),
          onDelete: () => void this.deleteScan(),
        });
      case "routine":
        if (this.recsError)
          return h(
            "div",
            { class: "body" },
            h("div", { class: "error", role: "alert" }, this.recsError),
            h(
              "button",
              { class: "btn block", onclick: () => void this.showRoutine() },
              COPY.tryAgain,
            ),
          );
        return this.recommendations
          ? renderRoutine({
              result: this.recommendations,
              tiers: this.tiers,
              onAdd: (p) => this.addToCart(p),
            })
          : h(
              "div",
              { class: "body" },
              h("div", { class: "spinner", role: "progressbar", "aria-label": "Loading" }),
              h("p", { class: "status", role: "status" }, COPY.buildingRoutine),
              h("p", { class: "muted", style: "text-align:center" }, COPY.buildingRoutineHint),
            );
      case "error":
      default:
        return h(
          "div",
          { class: "body" },
          h("div", { class: "error", role: "alert" }, this.errorMessage),
          h("button", { class: "btn block", onclick: () => this.go("capture") }, COPY.tryAgain),
        );
    }
  }

  private errorMessage = "";
  private fail(message: string) {
    this.cleanup();
    this.errorMessage = message;
    this.go("error");
  }

  // ------------------------------------------------------------------ steps

  private turnstileToken: string | null = null;

  /** Render Turnstile into a light-DOM child slotted into the consent step. */
  private mountTurnstile(onToken: () => void): HTMLElement | null {
    const sitekey = this.getAttribute("turnstile-sitekey");
    if (!sitekey) return null;
    this.querySelector('[slot="turnstile"]')?.remove();
    const holder = document.createElement("div");
    holder.slot = "turnstile";
    this.append(holder);
    type Turnstile = { render: (el: HTMLElement, o: Record<string, unknown>) => string };
    const render = () =>
      (window as unknown as { turnstile: Turnstile }).turnstile.render(holder, {
        sitekey,
        callback: (token: string) => {
          this.turnstileToken = token;
          onToken();
        },
        "expired-callback": () => {
          this.turnstileToken = null;
          onToken();
        },
      });
    if ((window as unknown as { turnstile?: Turnstile }).turnstile) render();
    else {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = render;
      document.head.append(s);
    }
    return h("slot", { name: "turnstile" }) as unknown as HTMLElement;
  }

  private get privacyUrl(): string | null {
    const attr = this.getAttribute("privacy-url");
    if (attr) return attr;
    if (this.shop || !SCRIPT_SRC) return null;
    return `${new URL(SCRIPT_SRC, location.href).origin}/privacy`;
  }

  private consentView(): HTMLElement {
    // Start downloading the face scanner now: it loads while the shopper reads and ticks the
    // boxes instead of after "Continue". Failures are retried by the capture step.
    void loadLandmarker(this.mediaPipeSources()).catch(() => {});
    const age = h("input", { type: "checkbox", id: "ss-age" }) as HTMLInputElement;
    const agree = h("input", { type: "checkbox", id: "ss-agree" }) as HTMLInputElement;
    const retain = h("input", { type: "checkbox", id: "ss-retain" }) as HTMLInputElement;
    const btn = h(
      "button",
      { class: "btn block", disabled: true },
      COPY.continue,
    ) as HTMLButtonElement;
    const err = h("div");
    const needsTurnstile = this.hasAttribute("turnstile-sitekey");
    const sync = () =>
      (btn.disabled = !(age.checked && agree.checked && (!needsTurnstile || this.turnstileToken)));
    const turnstileSlot = this.mountTurnstile(sync);
    age.addEventListener("change", sync);
    agree.addEventListener("change", sync);
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        this.consentId = await this.api.createConsent({
          noticeVersion: NOTICE_VERSION,
          retainImage: retain.checked,
        });
        this.emit("skinscan:consent", { retainImage: retain.checked });
        this.go("capture");
      } catch (e) {
        err.replaceChildren(
          h("div", { class: "error", role: "alert" }, e instanceof Error ? e.message : String(e)),
        );
        btn.disabled = false;
      }
    });
    return h(
      "div",
      { class: "body" },
      h("h2", {}, COPY.consentTitle),
      h("ul", { class: "bullets" }, ...COPY.consentBody.map((t) => h("li", {}, t))),
      h("label", { class: "check", for: "ss-age" }, age, h("span", {}, COPY.ageCheck)),
      h("label", { class: "check", for: "ss-agree" }, agree, h("span", {}, COPY.consentCheck)),
      h(
        "label",
        { class: "check", for: "ss-retain" },
        retain,
        h("span", { class: "muted", style: "font-size:14px" }, COPY.retainCheck),
      ),
      this.privacyUrl
        ? h(
            "a",
            {
              href: this.privacyUrl,
              target: "_blank",
              rel: "noopener",
              class: "link",
              style: "justify-self:start;padding:0",
            },
            "Read the full privacy notice",
          )
        : null,
      turnstileSlot,
      err,
      btn,
    );
  }

  private captureView(): HTMLElement {
    const body = h(
      "div",
      { class: "body" },
      h("p", { class: "muted", style: "font-size:14px" }, COPY.cameraHelp),
    );
    const stageSlot = h(
      "div",
      {},
      h(
        "div",
        { class: "stage", style: "display:grid;place-items:center" },
        h("div", { class: "spinner" }),
      ),
      h("p", { class: "status" }, COPY.loadingModel),
    );
    const notice = h("div");
    const fileInput = h("input", {
      type: "file",
      accept: "image/*",
      class: "sr-only",
      id: "ss-file",
    }) as HTMLInputElement;
    const uploadBtn = h("button", { class: "btn secondary block" }, COPY.upload);
    uploadBtn.addEventListener("click", () => fileInput.click());
    body.append(stageSlot, notice, uploadBtn, fileInput);

    let landmarker: Landmarker | null = null;
    const ready = loadLandmarker(this.mediaPipeSources()).then((l) => (landmarker = l));

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      uploadBtn.setAttribute("disabled", "");
      try {
        await ready;
        const photo = await fromUpload(file, landmarker!, this.devFakeFace);
        this.camera?.stop();
        if (photo.warnings.length)
          notice.replaceChildren(h("div", { class: "warn" }, photo.warnings.join(" · ")));
        void this.startScan(photo);
      } catch (e) {
        notice.replaceChildren(
          h("div", { class: "error", role: "alert" }, e instanceof Error ? e.message : String(e)),
        );
        uploadBtn.removeAttribute("disabled");
        fileInput.value = "";
      }
    });

    void (async () => {
      try {
        await ready;
        if (this.view !== "capture") return;
        this.camera = new CameraCapture(landmarker!);
        await this.camera.start();
        stageSlot.replaceChildren(this.camera.el);
        const photo = await this.camera.next();
        void this.startScan(photo);
      } catch (e) {
        if (e instanceof CaptureError) {
          stageSlot.replaceChildren(h("div", { class: "warn" }, e.message));
        } else if (e instanceof ScannerUnavailableError) {
          stageSlot.replaceChildren(h("div", { class: "error", role: "alert" }, e.message));
          uploadBtn.setAttribute("disabled", ""); // uploads need the same face detector
        } else {
          stageSlot.replaceChildren(
            h(
              "div",
              { class: "error", role: "alert" },
              "We couldn't start the face scanner on this device. Please try another browser.",
            ),
          );
        }
      }
    })();
    return body;
  }

  private statusEl = h("p", { class: "status", role: "status", "aria-live": "polite" });
  private progressBar = h("i", { style: "width:8%" });

  private scanningView(): HTMLElement {
    const stage = h("div", {
      class: "stage",
      style: this.photo ? `aspect-ratio:${this.photo.width}/${this.photo.height}` : "",
    });
    if (this.animation) stage.append(this.animation.canvas);
    return h(
      "div",
      { class: "body" },
      stage,
      this.statusEl,
      h("div", { class: "progress" }, this.progressBar),
      h("p", { class: "muted", style: "text-align:center" }, COPY.disclaimer),
    );
  }

  private async startScan(photo: CapturedPhoto) {
    if (!this.consentId) return this.go("consent");
    this.photo = photo;
    this.scan = null;
    this.recommendations = null;
    this.recsPromise = null;
    this.recsError = null;
    const landmarker = await loadLandmarker(this.mediaPipeSources());
    this.animation = new ScanAnimation(
      photo,
      photo.landmarks,
      landmarker.tessellation,
      this.accent,
    );
    this.statusEl.textContent = "Mapping facial zones…";
    this.go("scanning");
    this.animation.play();
    this.abort = new AbortController();
    // Real stages set a floor; between them the bar eases forward so it never looks stuck.
    const startedAt = performance.now();
    let stageIndex = -1;
    let width = 0;
    const paint = () => {
      width = progressWidth(stageIndex, performance.now() - startedAt, width);
      this.progressBar.style.width = `${width.toFixed(1)}%`;
    };
    paint();
    const ticker = setInterval(paint, 250);
    try {
      const { scan: created, cached } = await this.api.createScan({
        image: photo.blob,
        consentId: this.consentId,
        landmarks: photo.landmarks,
        width: photo.width,
        height: photo.height,
      });
      const scan = cached
        ? created
        : await this.api.follow(
            created.id,
            (stage, message) => {
              if (message) this.statusEl.textContent = message;
              stageIndex = Math.max(stageIndex, (SCAN_STAGES as readonly string[]).indexOf(stage));
              paint();
            },
            this.abort.signal,
          );
      clearInterval(ticker);
      this.progressBar.style.width = "100%";
      await this.animation?.finish();
      this.animation?.stop();
      this.scan = scan;
      this.emit("skinscan:scan-complete", { scanId: scan.id, result: scan.result });
      this.go("results");
      // Start ranking now so the routine is (nearly) ready when "Treat these issues" is tapped.
      if ((scan.result as SkinAnalysis | null)?.concerns?.some((c) => !c.redFlag))
        void this.loadRecommendations().catch(() => {});
    } catch (e) {
      if (e instanceof ApiError && e.code === "aborted") return;
      this.fail(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      clearInterval(ticker);
    }
  }

  private loadRecommendations(): Promise<RecommendationResult> {
    if (this.recommendations) return Promise.resolve(this.recommendations);
    if (this.recsPromise) return this.recsPromise;
    const scanId = this.scan!.id;
    const p = this.api
      .getRecommendations(scanId)
      .then(({ recommendations }) => {
        if (this.scan?.id !== scanId) return recommendations; // a newer scan replaced it
        this.recommendations = recommendations;
        this.emit("skinscan:recommendations", { scanId, result: recommendations });
        return recommendations;
      })
      .finally(() => {
        if (this.recsPromise === p) this.recsPromise = null;
      });
    this.recsPromise = p;
    return p;
  }

  private async showRoutine() {
    if (!this.scan) return;
    this.recsError = null;
    this.go("routine");
    if (this.recommendations) return;
    try {
      await this.loadRecommendations();
    } catch (e) {
      this.recsError = e instanceof Error ? e.message : COPY.routineFailed;
    }
    if (this.view === "routine") this.render();
  }

  /** Build the PDF report in the browser (includes the routine when it can be loaded). */
  private async downloadReport(): Promise<void> {
    if (!this.scan || !this.photo) return;
    const scan = this.scan;
    const photo = this.photo;
    // Include the routine if it's ready (or arrives quickly); never hold the PDF on a slow
    // ranking call.
    const recommendations = await Promise.race([
      this.loadRecommendations().catch(() => null),
      new Promise<null>((res) => setTimeout(() => res(null), 6000)),
    ]);
    const font = getComputedStyle(this).getPropertyValue("--ss-font").trim() || "sans-serif";
    const blob = await buildReport(
      {
        analysis: scan.result as SkinAnalysis,
        photo,
        landmarks: photo.landmarks,
        seed: scan.id,
        heading: this.getAttribute("heading"),
        toneLabels: this.getAttribute("tone-labels"),
        showSkinAge: this.showSkinAge,
        demo: scan.demo,
        recommendations,
        tiers: this.tiers,
      },
      font,
    );
    await saveFile(blob, reportFilename());
    this.emit("skinscan:report-download", { scanId: scan.id });
  }

  private async addToCart(products: RecommendedProduct[]): Promise<void> {
    const scanId = this.scan!.id;
    const items = products.map((p) => ({
      productId: p.productId,
      variantId: p.variantId,
      cartId: p.cartId,
      sku: p.sku,
      title: p.title,
      priceMinor: p.priceMinor,
      currency: p.currency,
    }));
    if (this.shop) {
      const cartItems = products
        .filter((p) => p.cartId)
        .map((p) => ({ id: Number(p.cartId), quantity: 1, properties: { _skinscan_id: scanId } }));
      const res = await fetch("/cart/add.js", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ items: cartItems }),
      });
      if (!res.ok) throw new Error("Could not add to cart");
      document.dispatchEvent(new CustomEvent("cart:refresh", { bubbles: true }));
    }
    this.emit("skinscan:add-to-cart", { scanId, items });
    void this.api.trackEvent(scanId, {
      type: "ADD_TO_CART",
      productIds: products.map((p) => p.productId),
      valueMinor: products.reduce((s, p) => s + (p.priceMinor ?? 0), 0),
    });
  }

  private async deleteScan() {
    if (!this.scan) return;
    try {
      await this.api.deleteScan(this.scan.id);
    } finally {
      this.scan = null;
      this.photo = null;
      this.cleanup();
      this.errorMessage = COPY.deleted;
      this.container.replaceChildren(h("div", { class: "inline-card" }, h("p", {}, COPY.deleted)));
      setTimeout(() => this.close(), 1500);
    }
  }
}
