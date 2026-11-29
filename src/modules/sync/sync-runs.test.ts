import { describe, expect, it } from "vitest";

import type { ResultadoRegistro } from "../../shared/database/generated/enums.js";
import type { RunRecord, SyncType } from "./sync.service.js";
import { describeCycle } from "./sync-runs.js";

const START = new Date("2026-11-27T10:00:00.000Z");
const EARLIER = new Date("2026-11-26T10:00:00.000Z");

interface RowOptions {
  resultado?: ResultadoRegistro;
  itensLidos?: number;
  itensAlterados?: number;
  modo?: "COMPLETA" | "INCREMENTAL";
  segundos?: number;
  ignorados?: number;
  detalhe?: string | null;
}

function row(tipo: SyncType, options: RowOptions = {}): RunRecord {
  const segundos = options.segundos ?? 0;
  return {
    tipo,
    iniciouEm: START,
    resultado: options.resultado ?? "SUCESSO",
    itensLidos: options.itensLidos ?? 0,
    detalhe: options.detalhe ?? null,
    relatorio: {
      itensIgnorados: Array.from(
        { length: options.ignorados ?? 0 },
        (_, i) => ({
          codigo: `X${String(i)}`,
          motivo: "reason",
        }),
      ),
      modo: options.modo ?? "INCREMENTAL",
      itensAlterados: options.itensAlterados ?? 0,
      esperouPorLimite: segundos > 0,
      segundosAguardandoLimite: segundos,
    },
  };
}

const clientes = (options?: RowOptions) =>
  row("SINCRONIZACAO_CLIENTES", options);
const produtos = (options?: RowOptions) =>
  row("SINCRONIZACAO_PRODUTOS", options);
const titulos = (options?: RowOptions) => row("SINCRONIZACAO_TITULOS", options);

// Every type already had a SUCESSO before this cycle.
const allSucceededBefore = {
  SINCRONIZACAO_CLIENTES: EARLIER,
  SINCRONIZACAO_PRODUTOS: EARLIER,
  SINCRONIZACAO_TITULOS: EARLIER,
};

describe("cycle description", () => {
  it("describes a successful incremental cycle without waits", () => {
    expect(
      describeCycle(
        [
          clientes({ itensLidos: 3, itensAlterados: 1 }),
          produtos({ itensLidos: 1 }),
          titulos({ itensLidos: 4, itensAlterados: 1 }),
        ],
        allSucceededBefore,
      ),
    ).toEqual({
      iniciouEm: START,
      tipo: "Incremental · clientes, produtos, títulos",
      resultado: "SUCESSO",
      resultadoTexto: "OK",
      detalhe: "8 lidos · 2 alterados",
    });
  });

  it("names a cycle where every type was a full load", () => {
    const item = describeCycle(
      [
        clientes({ modo: "COMPLETA" }),
        produtos({ modo: "COMPLETA" }),
        titulos({ modo: "COMPLETA" }),
      ],
      {},
    );

    expect(item.tipo).toBe("Carga completa · clientes, produtos, títulos");
  });

  it("names only the types of a cycle from before receivables", () => {
    expect(
      describeCycle([clientes(), produtos()], allSucceededBefore).tipo,
    ).toBe("Incremental · clientes, produtos");
    expect(
      describeCycle(
        [clientes({ modo: "COMPLETA" }), produtos({ modo: "COMPLETA" })],
        {},
      ).tipo,
    ).toBe("Carga completa · clientes, produtos");
  });

  it("names the full-load types of a mixed cycle", () => {
    expect(
      describeCycle(
        [clientes(), produtos(), titulos({ modo: "COMPLETA" })],
        allSucceededBefore,
      ).tipo,
    ).toBe("Incremental · carga completa de títulos");
    expect(
      describeCycle(
        [
          clientes(),
          produtos({ modo: "COMPLETA" }),
          titulos({ modo: "COMPLETA" }),
        ],
        allSucceededBefore,
      ).tipo,
    ).toBe("Incremental · carga completa de produtos e títulos");
  });

  it("deduces the mode of rows without one from the first success of their type", () => {
    const legacy = (tipo: SyncType): RunRecord => ({
      tipo,
      iniciouEm: START,
      resultado: "SUCESSO",
      itensLidos: 5,
      detalhe: null,
      relatorio: { itensIgnorados: [] },
    });

    // Clients succeeded before this cycle; this cycle is the first products success.
    const item = describeCycle(
      [legacy("SINCRONIZACAO_CLIENTES"), legacy("SINCRONIZACAO_PRODUTOS")],
      { SINCRONIZACAO_CLIENTES: EARLIER, SINCRONIZACAO_PRODUTOS: START },
    );

    expect(item).toMatchObject({
      tipo: "Incremental · carga completa de produtos",
      detalhe: "10 lidos · 0 alterados",
    });
  });

  it("reports a usage-limit wait on a successful cycle with the cycle's total seconds", () => {
    expect(
      describeCycle(
        [clientes({ segundos: 20 }), produtos(), titulos({ segundos: 40 })],
        allSucceededBefore,
      ).resultadoTexto,
    ).toBe("Limite de uso atingido (429) · aguardou 60 s e continuou");
  });

  it("uses the worst result, names its type, and adds the wait", () => {
    const item = describeCycle(
      [
        clientes({ segundos: 45 }),
        produtos(),
        titulos({ resultado: "PARCIAL", ignorados: 2 }),
      ],
      allSucceededBefore,
    );

    expect(item).toMatchObject({
      resultado: "PARCIAL",
      resultadoTexto:
        "Parcial · 2 item(ns) ignorado(s) em títulos · aguardou 45 s",
    });
  });

  it.each([
    [
      "ErpIndisponivelError (status 503, ERP status 503)",
      "Falhou · ERP fora do ar (503)",
    ],
    [
      "ErpIndisponivelError (status 503, ERP status 502)",
      "Falhou · ERP fora do ar (502)",
    ],
    [
      "ErpIndisponivelError (status 503, cause SEM_RESPOSTA)",
      "Falhou · ERP fora do ar (sem resposta)",
    ],
    [
      "ErpIndisponivelError (status 503, cause CHAVE_RECUSADA)",
      "Falhou · ERP recusou a chave de acesso",
    ],
    [
      "ErpIndisponivelError (status 503, cause RESPOSTA_INVALIDA)",
      "Falhou · resposta do ERP fora do formato esperado",
    ],
    // A row recorded before the cause existed (BACK-03).
    ["ErpIndisponivelError (status 503)", "Falhou · ERP fora do ar"],
    ["ErpLimiteDeUsoError (status 503)", "Falhou · limite de uso do ERP (429)"],
    [
      "Full load incomplete: read 3 items, the ERP reported 4; nothing was made inactive.",
      "Falhou · carga incompleta",
    ],
    [
      "Run abandoned: still in progress after 30 minutes.",
      "Falhou · execução interrompida",
    ],
    ["PrismaClientKnownRequestError P2034", "Falhou · erro ao gravar"],
    [
      "ErpRecusouError (status 422, ERP status 400)",
      "Falhou · ERP recusou a leitura (400)",
    ],
    ["ErpRecusouError (status 422)", "Falhou · ERP recusou a leitura"],
    ["TypeError", "Falhou · erro inesperado"],
    ["Unknown failure.", "Falhou · erro inesperado"],
  ])("describes the failure %s", (detalhe, texto) => {
    const item = describeCycle(
      [clientes(), produtos(), titulos({ resultado: "FALHA", detalhe })],
      allSucceededBefore,
    );

    expect(item).toMatchObject({
      resultado: "FALHA",
      resultadoTexto: `${texto} em títulos`,
    });
  });

  it("names no type when every run has the same result", () => {
    const detalhe = "ErpIndisponivelError (status 503, ERP status 503)";

    expect(
      describeCycle(
        [
          clientes({ resultado: "FALHA", detalhe }),
          produtos({ resultado: "FALHA", detalhe }),
          titulos({ resultado: "FALHA", detalhe }),
        ],
        allSucceededBefore,
      ).resultadoTexto,
    ).toBe("Falhou · ERP fora do ar (503)");
  });

  it("names the first type in cycle order on a tie for the worst result", () => {
    const detalhe = "ErpIndisponivelError (status 503, ERP status 503)";

    expect(
      describeCycle(
        [
          clientes(),
          produtos({ resultado: "FALHA", detalhe }),
          titulos({ resultado: "FALHA", detalhe: "TypeError" }),
        ],
        allSucceededBefore,
      ).resultadoTexto,
    ).toBe("Falhou · ERP fora do ar (503) em produtos");
  });

  it("describes a cycle in progress", () => {
    const running = (tipo: SyncType): RunRecord => ({
      tipo,
      iniciouEm: START,
      resultado: "EM_ANDAMENTO",
      itensLidos: 0,
      detalhe: null,
      relatorio: null,
    });

    expect(
      describeCycle(
        [
          running("SINCRONIZACAO_CLIENTES"),
          running("SINCRONIZACAO_PRODUTOS"),
          running("SINCRONIZACAO_TITULOS"),
        ],
        allSucceededBefore,
      ),
    ).toMatchObject({
      resultado: "EM_ANDAMENTO",
      resultadoTexto: "Em andamento",
      detalhe: "0 lidos · 0 alterados",
    });
  });
});
