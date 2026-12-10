import { describe, expect, it, vi } from "vitest";

import type { TriageModelClient } from "../../src/modules/triage/triage-agent.js";
import { buildTextPdf } from "./synthetic-pdf.js";
import { measureTriage, summarizeRuns } from "./triage-measurement.js";
import type { MeasuredRun } from "./triage-measurement.js";

function run(duracaoMs: number, cost: number | null, erro = null): MeasuredRun {
  return {
    tipo: "PEDIDO",
    erro,
    modelo: "claude-haiku-5-5",
    duracaoMs,
    tentativas: 2,
    tokensEntrada: 10,
    tokensSaida: 1,
    custoEstimadoMicrodolares: cost,
  };
}

function answer(value: unknown) {
  return {
    stop_reason: "end_turn" as const,
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    usage: { input_tokens: 1_000, output_tokens: 100 },
  };
}

describe("summarizeRuns", () => {
  it("reports the median and maximum duration and the mean cost", () => {
    expect(
      summarizeRuns([run(9_000, 900), run(1_000, 100), run(4_000, 200)]),
    ).toEqual({
      documents: 3,
      errors: 0,
      p50Ms: 4_000,
      maxMs: 9_000,
      meanCostMicrodollars: 400,
    });
  });

  it("averages the two middle durations of an even sample", () => {
    expect(summarizeRuns([run(1_000, 1), run(3_000, 1)]).p50Ms).toBe(2_000);
  });

  it("has no mean cost when any document has no cost", () => {
    expect(
      summarizeRuns([run(1, 10), run(1, null)]).meanCostMicrodollars,
    ).toBeNull();
  });
});

describe("measureTriage", () => {
  const customers = [
    {
      codigo: "C0001",
      razao_social: "Cliente Sintético",
      cnpj: "00.000.000/0001-00",
      cidade: "Recife",
      uf: null,
      situacao: "ATIVO" as const,
    },
  ];

  function input(execute: boolean) {
    const create = vi.fn<TriageModelClient["messages"]["create"]>();
    const lines: string[] = [];
    return {
      create,
      lines,
      input: {
        execute,
        documents: [Buffer.from(buildTextPdf(["PEDIDO"]))],
        customers,
        client: { messages: { create } },
        model: "claude-haiku-5-5",
        fallbackModel: "claude-sonnet-5-5",
        log: (line: string) => lines.push(line),
      },
    };
  }

  it("calls no model on a dry run", async () => {
    const { create, lines, input: options } = input(false);

    await expect(measureTriage(options)).resolves.toEqual([]);

    expect(create).not.toHaveBeenCalled();
    expect(lines.join("\n")).toContain("1 document");
  });

  it("runs the production triage flow with lookups and reports each execution", async () => {
    const { create, lines, input: options } = input(true);
    create
      .mockResolvedValueOnce({
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "toolu_name",
            name: "buscar_cliente_por_nome",
            input: { nome: "Cliente Sintético" },
          },
        ],
        usage: { input_tokens: 1_000, output_tokens: 100 },
      })
      .mockResolvedValueOnce(
        answer({
          legivel: true,
          tipo: "outro",
          motivo: "Documento de outro tipo.",
          observacoes: [],
        }),
      );

    const runs = await measureTriage(options);

    expect(runs).toEqual([
      expect.objectContaining({
        tipo: "OUTRO",
        erro: null,
        modelo: "claude-haiku-5-5",
        tentativas: 2,
        tokensEntrada: 2_000,
        tokensSaida: 200,
        custoEstimadoMicrodolares: 300,
      }),
    ]);
    // File names carry customer names, so only the position is printed.
    expect(lines.join("\n")).toContain("#1");
    expect(lines.join("\n")).not.toContain("Sintético");
  });
});
