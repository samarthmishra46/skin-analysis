import { afterEach, describe, expect, it, vi } from "vitest";
import { Api, ApiError } from "../src/api";

const api = new Api(
  { mode: "direct", baseUrl: "https://x.test/api/v1", publishableKey: "pk" },
  "anon12345",
);
const reply = (status: number, body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
const routine = { products: [], missing: [], notes: [], catalogVersion: "1" };

afterEach(() => vi.unstubAllGlobals());

describe("getRecommendations", () => {
  it("keeps asking while the server says pending, then returns the routine", async () => {
    const fetch = vi
      .fn()
      .mockReturnValueOnce(reply(202, { status: "pending", retryAfterMs: 1000 }))
      .mockReturnValueOnce(reply(202, { status: "pending", retryAfterMs: 1000 }))
      .mockReturnValueOnce(reply(200, { recommendations: routine }));
    vi.stubGlobal("fetch", fetch);
    vi.useFakeTimers();
    const p = api.getRecommendations("a".repeat(24));
    await vi.runAllTimersAsync();
    await expect(p).resolves.toEqual({ recommendations: routine });
    expect(fetch).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it("retries transient failures (5xx, a proxy cutting the request) but not client errors", async () => {
    vi.useFakeTimers();
    const flaky = vi
      .fn()
      .mockReturnValueOnce(Promise.resolve(new Response("<html>504</html>", { status: 504 })))
      .mockReturnValueOnce(reply(200, { recommendations: routine }));
    vi.stubGlobal("fetch", flaky);
    const ok = api.getRecommendations("a".repeat(24));
    await vi.runAllTimersAsync();
    await expect(ok).resolves.toEqual({ recommendations: routine });

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockReturnValue(reply(404, { error: { code: "not_found", message: "Scan not found." } })),
    );
    await expect(api.getRecommendations("a".repeat(24))).rejects.toThrow("Scan not found.");
    vi.useRealTimers();
  });

  it("gives up with a clear message after the deadline", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => reply(202, { status: "pending" })),
    );
    const p = api.getRecommendations("a".repeat(24), { deadlineMs: 10_000 });
    const caught = p.catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const err = await caught;
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toMatch(/taking longer than usual/);
    vi.useRealTimers();
  });
});
