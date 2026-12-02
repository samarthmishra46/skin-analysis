import { afterEach, describe, expect, it, vi } from "vitest";
import { COPY } from "../src/copy";
import {
  hasWebGl2,
  loadLandmarker,
  mediaPipeAssets,
  ScannerUnavailableError,
} from "../src/mediapipe";

afterEach(() => vi.restoreAllMocks());

describe("loadLandmarker", () => {
  it("fails fast with a clear message when WebGL2 is unavailable", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(hasWebGl2()).toBe(false);
    const err = await loadLandmarker(mediaPipeAssets(null)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScannerUnavailableError);
    expect((err as Error).message).toBe(COPY.noWebGl);
  });

  it("gives up after the timeout instead of spinning forever", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
    // A bundle URL that never loads stands in for a hung MediaPipe init.
    const hung = {
      bundleUrl: "data:text/javascript,await new Promise(()=>{})",
      wasmBase: "",
      modelUrl: "",
    };
    const err = await loadLandmarker(hung, 50).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScannerUnavailableError);
    expect((err as Error).message).toBe(COPY.scannerTimeout);
  });
});
