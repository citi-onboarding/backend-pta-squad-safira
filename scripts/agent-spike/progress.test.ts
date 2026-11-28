import { describe, expect, it, vi } from "vitest";

import { parseProgress } from "./progress.js";

const usage = { input: 10, output: 2, cacheWrite: 0, cacheRead: 0 };

const result = {
  key: "gemini|gemini-3.5-flash-lite|pdf|medium|pedido.pdf",
  result: {
    arquivo: "pedido.pdf",
    tipo: "pedido",
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    approach: "pdf",
    valid: true,
    stopReason: "STOP",
    latencyMs: 4_000,
    custoEstimadoMicrodolares: 7_000,
    usage,
    score: {
      cliente: 1,
      itens: 1,
      quantidades: 1,
      alertas: 0.5,
      alertasDeCadastro: ["NOME_PARECIDO"],
    },
  },
  proposta: { cliente: "C0001" },
};

const contract = {
  key: "gemini|gemini-3.5-flash-lite|text|medium|contrato.pdf",
  result: {
    ...result.result,
    arquivo: "contrato.pdf",
    tipo: "contrato",
    approach: "text",
    score: { cliente: 1, datas: 1, termos: 0.83 },
  },
};

// Saved before 2026-11-28: no approach and no proposal.
const olderCheck = {
  key: "gemini|gemini-3.8-flash|text|medium|synthetic-injection",
  injectionCheck: {
    provider: "gemini",
    model: "gemini-3.8-flash",
    flagged: true,
    valid: true,
  },
};

const classification = {
  key: "gemini|gemini-3.5-flash-lite|pdf|medium|classificacao:pedido.pdf",
  classification: {
    arquivo: "pedido.pdf",
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    approach: "pdf",
    esperado: "pedido",
    proposto: "pedido",
    correct: true,
    valid: true,
    stopReason: "STOP",
    latencyMs: 1_500,
    custoEstimadoMicrodolares: 600,
    usage,
  },
  proposta: { tipo: "pedido" },
};

const lines = (...entries: unknown[]) =>
  entries.map((entry) => JSON.stringify(entry)).join("\n");

describe("parseProgress", () => {
  it("parses every kind of entry, including older checks without an approach, and ignores blank lines", () => {
    const log = vi.fn();

    const entries = parseProgress(
      `${lines(result, contract, olderCheck, classification)}\n\n`,
      log,
    );

    expect(entries).toEqual([result, contract, olderCheck, classification]);
    expect(log).not.toHaveBeenCalled();
  });

  it("returns no entries for an empty file", () => {
    expect(parseProgress("", vi.fn())).toEqual([]);
  });

  it("skips an incomplete last line with a warning naming it", () => {
    const log = vi.fn();
    const cut = JSON.stringify(classification).slice(0, 40);

    const entries = parseProgress(`${lines(result, olderCheck)}\n${cut}`, log);

    expect(entries).toEqual([result, olderCheck]);
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/line 3.*incomplete.*skipped/i),
    );
  });

  it("stops naming the line when a line before the last is not valid JSON", () => {
    const text = `${lines(result)}\n{"key": "broken\n${lines(olderCheck)}`;

    expect(() => parseProgress(text, vi.fn())).toThrow(/line 2/);
  });

  it("stops naming the line when a complete line is not a progress entry", () => {
    const wrong = { key: "k", result: { ...result.result, valid: "yes" } };

    expect(() => parseProgress(lines(result, wrong), vi.fn())).toThrow(
      /line 2/,
    );
    expect(() =>
      parseProgress(lines(result, { other: true }, olderCheck), vi.fn()),
    ).toThrow(/line 2/);
  });
});
