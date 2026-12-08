import { describe, expect, it } from "vitest";

import { parseEnvironment } from "./env.js";

const validEnvironment = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/test",
  CORS_ORIGINS: "http://localhost:5173, https://example.com ",
  ERP_API_URL: "https://erp.example.com",
  ERP_API_KEY: "erp-test-key",
  SESSION_SECRET: "a-test-secret-that-is-long-enough-for-hs256",
};

const triageDefaults = {
  UPLOADS_DIR: "./data/uploads",
  TRIAGE_MODEL: "claude-haiku-5-5",
  TRIAGE_FALLBACK_MODEL: "claude-sonnet-5-5",
};

describe("parseEnvironment", () => {
  it("parses defaults and a comma-separated CORS allowlist", () => {
    const environment = parseEnvironment(validEnvironment);

    expect(environment.SERVER_PORT).toBe(3001);
    expect(environment.corsOrigins).toEqual([
      "http://localhost:5173",
      "https://example.com",
    ]);
  });

  it("rejects invalid database URLs", () => {
    expect(() =>
      parseEnvironment({
        ...validEnvironment,
        DATABASE_URL: "mysql://localhost/test",
      }),
    ).toThrow();
  });

  it("rejects an empty CORS allowlist", () => {
    expect(() =>
      parseEnvironment({ ...validEnvironment, CORS_ORIGINS: " , " }),
    ).toThrow("CORS_ORIGINS must contain at least one origin.");
  });

  it("requires a session secret with at least 32 characters", () => {
    expect(() =>
      parseEnvironment({ ...validEnvironment, SESSION_SECRET: undefined }),
    ).toThrow();
    expect(() =>
      parseEnvironment({ ...validEnvironment, SESSION_SECRET: "too-short" }),
    ).toThrow();
  });

  it("trusts no proxy by default", () => {
    expect(parseEnvironment(validEnvironment).TRUST_PROXY).toBe(0);
  });

  it("reads the number of trusted proxies", () => {
    expect(
      parseEnvironment({ ...validEnvironment, TRUST_PROXY: "1" }).TRUST_PROXY,
    ).toBe(1);
  });

  it("rejects a number of trusted proxies that is not a whole number", () => {
    expect(() =>
      parseEnvironment({ ...validEnvironment, TRUST_PROXY: "-1" }),
    ).toThrow();
    expect(() =>
      parseEnvironment({ ...validEnvironment, TRUST_PROXY: "true" }),
    ).toThrow();
  });

  it("accepts a missing model key", () => {
    const environment = parseEnvironment(validEnvironment);

    expect(environment.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("exposes a non-empty model key", () => {
    const environment = parseEnvironment({
      ...validEnvironment,
      ANTHROPIC_API_KEY: "model-test-key",
    });

    expect(environment.ANTHROPIC_API_KEY).toBe("model-test-key");
  });

  it("treats an empty Anthropic key as absent", () => {
    const environment = parseEnvironment({
      ...validEnvironment,
      ANTHROPIC_API_KEY: "",
    });

    expect(environment.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("defaults the upload directory and both model IDs", () => {
    expect(parseEnvironment(validEnvironment)).toMatchObject(triageDefaults);
  });

  it.each([
    ["UPLOADS_DIR", "./data/custom-uploads"],
    ["TRIAGE_MODEL", "triage-primary"],
    ["TRIAGE_FALLBACK_MODEL", "triage-fallback"],
  ])("honors an independent override for %s", (name, value) => {
    const environment = parseEnvironment({
      ...validEnvironment,
      [name]: value,
    });

    expect(environment).toMatchObject({ ...triageDefaults, [name]: value });
  });

  it("does not expose the evaluation-only Gemini key", () => {
    const environment = parseEnvironment({
      ...validEnvironment,
      GEMINI_API_KEY: "gemini-test-key",
    });

    expect(environment).not.toHaveProperty("GEMINI_API_KEY");
  });

  it("ignores an empty Gemini key", () => {
    expect(() =>
      parseEnvironment({ ...validEnvironment, GEMINI_API_KEY: "" }),
    ).not.toThrow();
  });

  it("exposes a valid ERP configuration", () => {
    const environment = parseEnvironment(validEnvironment);

    expect(environment.ERP_API_URL).toBe("https://erp.example.com");
    expect(environment.ERP_API_KEY).toBe("erp-test-key");
  });

  it("rejects a missing ERP key", () => {
    const withoutKey: Record<string, string> = { ...validEnvironment };
    delete withoutKey.ERP_API_KEY;

    expect(() => parseEnvironment(withoutKey)).toThrow();
  });

  it("rejects an empty ERP key", () => {
    expect(() =>
      parseEnvironment({ ...validEnvironment, ERP_API_KEY: "" }),
    ).toThrow();
  });

  it("rejects an ERP URL that is not absolute", () => {
    expect(() =>
      parseEnvironment({ ...validEnvironment, ERP_API_URL: "erp.example.com" }),
    ).toThrow();
  });
});
