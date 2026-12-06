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
  falha?: object;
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
      ...(options.falha === undefined ? {} : { falha: options.falha }),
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

  const erp = (erpStatus: number) => ({
    tipo: "ERP_INDISPONIVEL",
    causa: "INDISPONIVEL",
    erpStatus,
  });
  const keyRefused = {
    tipo: "ERP_INDISPONIVEL",
    causa: "CHAVE_RECUSADA",
    erpStatus: 401,
  };

  it.each([
    [erp(503), "Falhou · ERP fora do ar (503)"],
    [erp(502), "Falhou · ERP fora do ar (502)"],
    [
      { tipo: "ERP_INDISPONIVEL", causa: "SEM_RESPOSTA" },
      "Falhou · ERP fora do ar (sem resposta)",
    ],
    [keyRefused, "Falhou · ERP recusou a chave de acesso"],
    [
      { tipo: "ERP_INDISPONIVEL", causa: "RESPOSTA_INVALIDA" },
      "Falhou · resposta do ERP fora do formato esperado",
    ],
    [{ tipo: "ERP_INDISPONIVEL" }, "Falhou · ERP fora do ar"],
    [{ tipo: "ERP_LIMITE_DE_USO" }, "Falhou · limite de uso do ERP (429)"],
    [{ tipo: "CARGA_INCOMPLETA" }, "Falhou · carga incompleta"],
    [{ tipo: "EXECUCAO_INTERROMPIDA" }, "Falhou · execução interrompida"],
    [{ tipo: "ERRO_AO_GRAVAR" }, "Falhou · erro ao gravar"],
    [
      { tipo: "ERP_RECUSOU", erpStatus: 400 },
      "Falhou · ERP recusou a leitura (400)",
    ],
    [{ tipo: "ERP_RECUSOU" }, "Falhou · ERP recusou a leitura"],
    [{ tipo: "INESPERADO" }, "Falhou · erro inesperado"],
  ])("describes the failure %o from the report", (falha, texto) => {
    const item = describeCycle(
      [
        clientes(),
        produtos(),
        // The detail no longer decides the text.
        titulos({ resultado: "FALHA", falha, detalhe: "TypeError" }),
      ],
      allSucceededBefore,
    );

    expect(item).toMatchObject({
      resultado: "FALHA",
      resultadoTexto: `${texto} em títulos`,
    });
  });

  // Rows recorded before the report had the cause (BACK-03).
  it.each([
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
    ["ErpRecusouError (status 422)", "Falhou · ERP recusou a leitura"],
    ["TypeError", "Falhou · erro inesperado"],
    [null, "Falhou · erro inesperado"],
  ])("describes a row without the cause by its detail %s", (detalhe, texto) => {
    const legacy: RunRecord = {
      ...titulos({ resultado: "FALHA", detalhe }),
      relatorio: { itensIgnorados: [] },
    };

    expect(
      describeCycle([clientes(), produtos(), legacy], allSucceededBefore)
        .resultadoTexto,
    ).toBe(`${texto} em títulos`);
  });

  it("names no type when every run has the same result and text", () => {
    expect(
      describeCycle(
        [
          clientes({ resultado: "FALHA", falha: erp(503) }),
          produtos({ resultado: "FALHA", falha: erp(503) }),
          titulos({ resultado: "FALHA", falha: erp(503) }),
        ],
        allSucceededBefore,
      ).resultadoTexto,
    ).toBe("Falhou · ERP fora do ar (503)");
  });

  it("names every type with the worst result when they share the text", () => {
    expect(
      describeCycle(
        [
          clientes({ resultado: "FALHA", falha: erp(503) }),
          produtos({ resultado: "FALHA", falha: erp(503) }),
          titulos(),
        ],
        allSucceededBefore,
      ).resultadoTexto,
    ).toBe("Falhou · ERP fora do ar (503) em clientes e produtos");
  });

  it("names each cause with its types when the worst runs differ", () => {
    expect(
      describeCycle(
        [
          clientes({ resultado: "FALHA", falha: erp(503) }),
          produtos({ resultado: "FALHA", falha: keyRefused }),
          titulos(),
        ],
        allSucceededBefore,
      ).resultadoTexto,
    ).toBe(
      "Falhou · ERP fora do ar (503) em clientes; ERP recusou a chave de acesso em produtos",
    );
  });

  it("names each cause even when every run failed", () => {
    expect(
      describeCycle(
        [
          clientes({ resultado: "FALHA", falha: erp(503) }),
          produtos({ resultado: "FALHA", falha: erp(503) }),
          titulos({ resultado: "FALHA", falha: { tipo: "INESPERADO" } }),
        ],
        allSucceededBefore,
      ).resultadoTexto,
    ).toBe(
      "Falhou · ERP fora do ar (503) em clientes e produtos; erro inesperado em títulos",
    );
  });

  it("names each partial type with its skipped items", () => {
    expect(
      describeCycle(
        [
          clientes({ resultado: "PARCIAL", ignorados: 1 }),
          produtos(),
          titulos({ resultado: "PARCIAL", ignorados: 2, segundos: 30 }),
        ],
        allSucceededBefore,
      ).resultadoTexto,
    ).toBe(
      "Parcial · 1 item(ns) ignorado(s) em clientes; 2 item(ns) ignorado(s) em títulos · aguardou 30 s",
    );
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
