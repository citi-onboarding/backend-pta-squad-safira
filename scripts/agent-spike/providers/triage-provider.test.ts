import { describe, expect, it } from "vitest";

import {
  isRateLimited,
  isRejectedRequest,
  isUnavailable,
  parseJsonOrNull,
  parseProvider,
  PROVIDERS,
} from "./triage-provider.js";

describe("parseProvider", () => {
  it("accepts gemini and anthropic", () => {
    expect(parseProvider("gemini")).toBe("gemini");
    expect(parseProvider("anthropic")).toBe("anthropic");
  });

  it("treats a missing or empty value as no provider", () => {
    expect(parseProvider(undefined)).toBeUndefined();
    expect(parseProvider("")).toBeUndefined();
  });

  it("rejects any other value, naming it", () => {
    expect(() => parseProvider("openai")).toThrow(
      "Unknown AGENT_SPIKE_PROVIDER: openai",
    );
  });
});

describe("PROVIDERS", () => {
  it("runs Gemini 3.8 Flash with GEMINI_API_KEY", () => {
    expect(PROVIDERS.gemini).toEqual({
      keyVariable: "GEMINI_API_KEY",
      defaultModels: ["gemini-3.8-flash"],
    });
  });

  it("runs Claude Haiku 5.5 and Sonnet 5.5 with ANTHROPIC_API_KEY", () => {
    expect(PROVIDERS.anthropic).toEqual({
      keyVariable: "ANTHROPIC_API_KEY",
      defaultModels: ["claude-haiku-5-5", "claude-sonnet-5-5"],
    });
  });
});

describe("isRateLimited", () => {
  it("recognizes an HTTP 429 error from either SDK", () => {
    expect(
      isRateLimited(Object.assign(new Error("quota"), { status: 429 })),
    ).toBe(true);
  });

  it("rejects other errors and values", () => {
    expect(
      isRateLimited(Object.assign(new Error("down"), { status: 500 })),
    ).toBe(false);
    expect(isRateLimited(new Error("plain"))).toBe(false);
    expect(isRateLimited(null)).toBe(false);
    expect(isRateLimited("429")).toBe(false);
  });
});

describe("isUnavailable", () => {
  it("recognizes an HTTP 503 error from either SDK", () => {
    expect(
      isUnavailable(Object.assign(new Error("high demand"), { status: 503 })),
    ).toBe(true);
  });

  it("rejects a rate limit, other errors, and other values", () => {
    expect(
      isUnavailable(Object.assign(new Error("quota"), { status: 429 })),
    ).toBe(false);
    expect(isUnavailable(new Error("plain"))).toBe(false);
    expect(isUnavailable(undefined)).toBe(false);
  });
});

describe("isRejectedRequest", () => {
  it("recognizes an HTTP 400 or 413 error from either SDK", () => {
    expect(
      isRejectedRequest(Object.assign(new Error("bad"), { status: 400 })),
    ).toBe(true);
    expect(
      isRejectedRequest(Object.assign(new Error("too large"), { status: 413 })),
    ).toBe(true);
  });

  it("rejects an authentication error, a rate limit, and other values", () => {
    expect(
      isRejectedRequest(Object.assign(new Error("key"), { status: 401 })),
    ).toBe(false);
    expect(
      isRejectedRequest(Object.assign(new Error("quota"), { status: 429 })),
    ).toBe(false);
    expect(isRejectedRequest(new Error("plain"))).toBe(false);
  });
});

describe("parseJsonOrNull", () => {
  it("parses JSON text", () => {
    expect(parseJsonOrNull('{"tipo":"pedido"}')).toEqual({ tipo: "pedido" });
  });

  it("returns null for missing text or text that is not JSON", () => {
    expect(parseJsonOrNull(undefined)).toBeNull();
    expect(parseJsonOrNull('{"tipo": "ped')).toBeNull();
  });
});
