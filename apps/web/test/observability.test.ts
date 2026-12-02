import { describe, expect, it } from "vitest";
import { buildEnvelope, parseDsn } from "../lib/observability";

describe("Sentry envelope", () => {
  it("parses DSNs", () => {
    expect(parseDsn("https://abc123@o1.ingest.sentry.io/4505")).toEqual({
      publicKey: "abc123",
      host: "o1.ingest.sentry.io",
      projectId: "4505",
      protocol: "https",
      path: "",
    });
    expect(parseDsn("not a dsn")).toBeNull();
    expect(parseDsn(undefined)).toBeNull();
  });

  it("builds a 3-line envelope with the exception", () => {
    const { body, eventId } = buildEnvelope(
      new TypeError("boom"),
      { tags: { area: "scan" } },
      "https://k@h/1",
    );
    const [header, item, event] = body.split("\n").map((l) => JSON.parse(l));
    expect(header.event_id).toBe(eventId);
    expect(item).toEqual({ type: "event" });
    expect(event.exception.values[0]).toMatchObject({ type: "TypeError", value: "boom" });
    expect(event.tags).toEqual({ area: "scan" });
  });
});
