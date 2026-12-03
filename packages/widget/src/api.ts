/**
 * Transport between the widget and the core API.
 * - "direct": brand site / hosted page → https://app…/api/v1 with a publishable key.
 * - "proxy": Shopify storefront → same-origin /apps/skinscan/api/v1 (the app proxy signs and
 *   forwards; no key in the browser). SSE is not relied on through the proxy: we poll.
 */

import type { RecommendationResult, ScanProgressStage, SkinAnalysis } from "@repo/core";

export interface PublicScan {
  id: string;
  status: "PROCESSING" | "COMPLETED" | "FAILED" | "REJECTED";
  progress: ScanProgressStage;
  progressMessage: string;
  result: SkinAnalysis | null;
  error: string | null;
  demo: boolean;
}

export interface TransportConfig {
  mode: "direct" | "proxy";
  /** e.g. https://app.example.com/api/v1 or /apps/skinscan/api/v1 */
  baseUrl: string;
  publishableKey?: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class Api {
  constructor(
    private readonly cfg: TransportConfig,
    private readonly anonId: string,
  ) {}

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      ...(this.cfg.publishableKey ? { "x-skinscan-key": this.cfg.publishableKey } : {}),
      "x-anon-id": this.anonId,
      ...extra,
    };
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl}${path}`, {
        ...init,
        headers: this.headers(init.headers as Record<string, string>),
        credentials: this.cfg.mode === "proxy" ? "same-origin" : "omit",
      });
    } catch {
      throw new ApiError(0, "network", "Network error. Check your connection and try again.");
    }
    const body = (await res.json().catch(() => ({}))) as {
      error?: { code: string; message: string };
    } & T;
    if (!res.ok) {
      throw new ApiError(
        res.status,
        body.error?.code ?? "error",
        body.error?.message ?? "Something went wrong.",
      );
    }
    return body;
  }

  async createConsent(
    input: { noticeVersion: string; retainImage: boolean },
    turnstileToken?: string,
  ): Promise<string> {
    const r = await this.request<{ consentId: string }>("/consents", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(turnstileToken ? { "x-turnstile-token": turnstileToken } : {}),
      },
      body: JSON.stringify({ anonId: this.anonId, ageConfirmed: true, ...input }),
    });
    return r.consentId;
  }

  async createScan(input: {
    image: Blob;
    consentId: string;
    landmarks: { x: number; y: number; z: number }[];
    width: number;
    height: number;
  }): Promise<{ scan: PublicScan; cached: boolean }> {
    const form = new FormData();
    form.set("image", input.image, "selfie.jpg");
    form.set(
      "meta",
      JSON.stringify({
        consentId: input.consentId,
        anonId: this.anonId,
        landmarks: input.landmarks,
        imageWidth: input.width,
        imageHeight: input.height,
      }),
    );
    return this.request("/scans", { method: "POST", body: form });
  }

  getScan(id: string): Promise<{ scan: PublicScan }> {
    return this.request(`/scans/${id}`);
  }

  deleteScan(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/scans/${id}`, { method: "DELETE" });
  }

  /**
   * Ranked routine. The server answers 202 `{status:"pending"}` while it ranks (live models take
   * 20–40 s); keep asking until it's ready. Transient failures (network, 5xx, a proxy cutting a
   * slow request) are retried too: the server keeps ranking and caches the result.
   */
  async getRecommendations(
    scanId: string,
    opts: { deadlineMs?: number; signal?: AbortSignal } = {},
  ): Promise<{ recommendations: RecommendationResult }> {
    const deadline = Date.now() + (opts.deadlineMs ?? 120_000);
    let wait = 1_500;
    let lastErr: unknown = null;
    while (Date.now() < deadline) {
      if (opts.signal?.aborted) throw new ApiError(0, "aborted", "Cancelled.");
      try {
        const r = await this.request<{
          recommendations?: RecommendationResult;
          status?: string;
          retryAfterMs?: number;
        }>(`/scans/${scanId}/recommendations`, { method: "POST" });
        if (r.recommendations) return { recommendations: r.recommendations };
        wait = Math.min(Math.max(r.retryAfterMs ?? 2_000, 1_000), 5_000);
      } catch (e) {
        const transient =
          e instanceof ApiError && (e.status === 0 || e.status >= 500 || e.status === 429);
        if (!transient) throw e;
        lastErr = e;
        wait = Math.min(wait * 1.5, 6_000);
      }
      await new Promise((res) => setTimeout(res, wait));
    }
    throw lastErr instanceof ApiError
      ? lastErr
      : new ApiError(504, "timeout", "Your routine is taking longer than usual. Please try again.");
  }

  trackEvent(
    scanId: string,
    event: { type: "ADD_TO_CART"; productIds: string[]; valueMinor?: number },
  ) {
    return this.request(`/scans/${scanId}/events/conversion`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
    }).catch(() => undefined);
  }

  /**
   * Follow a scan until it finishes. Uses SSE in direct mode, falling back to polling if the
   * stream fails; always polls in proxy mode.
   */
  follow(
    id: string,
    onProgress: (stage: ScanProgressStage, message: string) => void,
    signal?: AbortSignal,
  ): Promise<PublicScan> {
    if (this.cfg.mode === "direct" && typeof EventSource !== "undefined") {
      return this.followSse(id, onProgress, signal).catch((err: unknown) => {
        if (err instanceof ApiError) throw err;
        return this.poll(id, onProgress, signal);
      });
    }
    return this.poll(id, onProgress, signal);
  }

  private followSse(
    id: string,
    onProgress: (stage: ScanProgressStage, message: string) => void,
    signal?: AbortSignal,
  ): Promise<PublicScan> {
    return new Promise((resolve, reject) => {
      const qs = new URLSearchParams({ anonId: this.anonId });
      if (this.cfg.publishableKey) qs.set("key", this.cfg.publishableKey);
      const es = new EventSource(`${this.cfg.baseUrl}/scans/${id}/events?${qs}`);
      const done = () => es.close();
      signal?.addEventListener("abort", () => {
        done();
        reject(new ApiError(0, "aborted", "Cancelled"));
      });
      es.addEventListener("progress", (e) => {
        const d = JSON.parse((e as MessageEvent).data) as {
          stage: ScanProgressStage;
          message: string;
        };
        onProgress(d.stage, d.message);
      });
      es.addEventListener("result", (e) => {
        done();
        resolve((JSON.parse((e as MessageEvent).data) as { scan: PublicScan }).scan);
      });
      es.addEventListener("failed", (e) => {
        done();
        const d = JSON.parse((e as MessageEvent).data) as { scan?: PublicScan; error?: string };
        reject(
          new ApiError(422, "scan_failed", d.scan?.error ?? d.error ?? "The analysis failed."),
        );
      });
      es.addEventListener("timeout", () => {
        done();
        reject(new Error("sse-timeout"));
      });
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED) {
          done();
          reject(new Error("sse-error"));
        }
      };
    });
  }

  private async poll(
    id: string,
    onProgress: (stage: ScanProgressStage, message: string) => void,
    signal?: AbortSignal,
  ): Promise<PublicScan> {
    const deadline = Date.now() + 120_000;
    let last = "";
    while (Date.now() < deadline) {
      if (signal?.aborted) throw new ApiError(0, "aborted", "Cancelled");
      const { scan } = await this.getScan(id);
      if (scan.progress !== last) {
        last = scan.progress;
        onProgress(scan.progress, scan.progressMessage);
      }
      if (scan.status === "COMPLETED") return scan;
      if (scan.status === "FAILED" || scan.status === "REJECTED") {
        throw new ApiError(422, "scan_failed", scan.error ?? "The analysis failed.");
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new ApiError(504, "timeout", "The analysis is taking too long. Please try again.");
  }
}

export function getAnonId(storage: Storage | undefined = globalThis.localStorage): string {
  const key = "skinscan_anon_id";
  try {
    let v = storage?.getItem(key);
    if (!v || !/^[A-Za-z0-9_-]{8,64}$/.test(v)) {
      v = (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`)
        .replace(/[^A-Za-z0-9]/g, "")
        .slice(0, 32);
      storage?.setItem(key, v);
    }
    return v;
  } catch {
    return `anon${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  }
}
