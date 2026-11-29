import { describe, expect, it, vi } from "vitest";

import {
  ErpIndisponivelError,
  ErpLimiteDeUsoError,
  ErpRecusouError,
} from "../../shared/erp/erp-client.service.js";
import type { SyncLogger, SyncType } from "./sync.service.js";
import type { TituloData } from "./sync-titulos.service.js";
import { SyncService } from "./sync.service.js";
import {
  erpCliente,
  erpProduto,
  erpTitulo,
  InMemorySyncRepository,
  many,
  prismaError,
  simulatedErp,
} from "./sync-test-doubles.js";

const T10 = new Date("2026-11-27T10:00:00.000Z");
const T11 = new Date("2026-11-27T11:00:00.000Z");
const T12 = new Date("2026-11-27T12:00:00.000Z");

function setup(titulos = [erpTitulo(1)]) {
  const erp = simulatedErp({
    clientes: many(3, (index) => erpCliente(index)),
    produtos: many(2, (index) => erpProduto(index)),
    titulos,
  });
  const repository = new InMemorySyncRepository();
  let current = T10;
  const logger: SyncLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const service = new SyncService({
    erpClient: erp.erpClient,
    repository,
    now: () => current,
    logger,
  });
  return {
    ...erp,
    repository,
    service,
    logger,
    at: (next: Date) => {
      current = next;
    },
  };
}

function runOf(repository: InMemorySyncRepository, tipo: SyncType) {
  return repository.runs.filter((run) => run.tipo === tipo).at(-1);
}

const stored = (numero: number, parcela = 1): string =>
  `${String(numero)}|${String(parcela)}`;

describe("receivable synchronization", () => {
  it("loads every receivable on the first cycle, after clients and products, with the ERP values", async () => {
    const { service, repository, mock } = setup([
      erpTitulo(1, { parcela: "1/3" }),
      erpTitulo(2, { cliente: "C002", status: "VENCIDO" }),
    ]);

    await service.runOnce();

    expect(mock.listTitulos.mock.calls[0]?.[0]).toEqual({
      pagina: 1,
      tamanho: 50,
    });
    expect(mock.listTitulos.mock.invocationCallOrder[0]).toBeGreaterThan(
      mock.listProdutos.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(repository.titulos.get(stored(900_001))).toEqual({
      numero: "900001",
      parcela: 1,
      clienteId: "id-C001",
      pedidoErp: "70001",
      valorCentavos: 10_001,
      emissao: new Date("2026-10-05"),
      vencimento: new Date("2026-11-04"),
      pagamento: null,
      status: "EM_ABERTO",
      origem: "ERP",
      atualizadoNoErpEm: new Date("2026-11-01T08:00:00.000Z"),
    } satisfies TituloData);
    expect(repository.titulos.get(stored(900_002))).toMatchObject({
      clienteId: "id-C002",
      status: "VENCIDO",
    });
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")).toMatchObject({
      resultado: "SUCESSO",
      itensLidos: 2,
      modo: "COMPLETA",
      itensAlterados: 2,
    });
  });

  it("stores a receivable paid in the ERP as PAGO, so it no longer counts as open", async () => {
    const { service, repository, state, at } = setup();
    await service.runOnce();
    state.titulos[0] = erpTitulo(1, {
      status: "PAGO",
      pagamento: "2026-11-20",
      atualizadoEm: "2026-11-27T10:30:00.000Z",
    });
    at(T11);

    await service.runOnce();

    expect(repository.titulos.get(stored(900_001))).toMatchObject({
      status: "PAGO",
      pagamento: new Date("2026-11-20"),
    });
    const open = [...repository.titulos.values()].filter(
      (titulo) => titulo.clienteId === "id-C001" && titulo.status !== "PAGO",
    );
    expect(open).toEqual([]);
  });

  it("takes over a spreadsheet receivable with the same number and installment", async () => {
    const { service, repository } = setup();
    repository.titulos.set(stored(900_001), {
      numero: "900001",
      parcela: 1,
      clienteId: "id-C001",
      pedidoErp: "70001",
      valorCentavos: 1,
      emissao: new Date("2026-10-05"),
      vencimento: new Date("2026-11-04"),
      pagamento: null,
      status: "EM_ABERTO",
      origem: "PLANILHA",
      atualizadoNoErpEm: null,
    });

    await service.runOnce();

    expect(repository.titulos.size).toBe(1);
    expect(repository.titulos.get(stored(900_001))).toMatchObject({
      origem: "ERP",
      valorCentavos: 10_001,
      atualizadoNoErpEm: new Date("2026-11-01T08:00:00.000Z"),
    });
  });

  it("reads the installment number in the forms the ERP and the spreadsheet use", async () => {
    const { service, repository } = setup([
      erpTitulo(1, { parcela: "01/03" }),
      erpTitulo(2, { parcela: "2 de 3" }),
      erpTitulo(3, { parcela: "3/3" }),
    ]);

    await service.runOnce();

    expect([...repository.titulos.keys()].sort()).toEqual([
      stored(900_001, 1),
      stored(900_002, 2),
      stored(900_003, 3),
    ]);
  });

  it("rewrites no receivable when the same data comes twice", async () => {
    const { service, repository, at } = setup([
      erpTitulo(1, { atualizadoEm: "2026-11-27T12:30:00.000Z" }),
    ]);
    await service.runOnce();
    const pages = repository.savedPages.filter(
      (saved) => saved.tipo === "SINCRONIZACAO_TITULOS",
    ).length;
    at(T11);

    await service.runOnce();

    expect(repository.titulos.size).toBe(1);
    expect(
      repository.savedPages.filter(
        (saved) => saved.tipo === "SINCRONIZACAO_TITULOS",
      ),
    ).toHaveLength(pages);
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")).toMatchObject({
      resultado: "SUCESSO",
      itensLidos: 1,
      itensAlterados: 0,
    });
  });

  it("leaves a receivable missing from the full load unchanged and logs how many there were", async () => {
    const { service, repository, logger } = setup();
    const missing: TituloData = {
      numero: "123",
      parcela: 1,
      clienteId: "id-C001",
      pedidoErp: "1",
      valorCentavos: 500,
      emissao: new Date("2026-01-01"),
      vencimento: new Date("2026-02-01"),
      pagamento: null,
      status: "EM_ABERTO",
      origem: "PLANILHA",
      atualizadoNoErpEm: null,
    };
    repository.titulos.set(stored(123), missing);

    await service.runOnce();

    expect(repository.titulos.get(stored(123))).toEqual(missing);
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")?.resultado).toBe(
      "SUCESSO",
    );
    expect(logger.info).toHaveBeenCalledWith(
      {
        sync: expect.objectContaining({
          tipo: "SINCRONIZACAO_TITULOS",
          titulosForaDaCarga: 1,
        }) as unknown,
      },
      expect.any(String),
    );
  });

  it("asks only for receivables changed since 5 minutes before the last SUCESSO start", async () => {
    const { service, mock, at } = setup();
    await service.runOnce();
    mock.listTitulos.mockClear();
    at(T11);

    await service.runOnce();

    expect(mock.listTitulos.mock.calls[0]?.[0]).toEqual({
      pagina: 1,
      tamanho: 50,
      atualizadoDesde: "2026-11-27T09:55:00.000Z",
    });
  });

  it("ends SUCESSO when the ERP has no receivables", async () => {
    const { service, repository } = setup([]);

    await service.runOnce();

    expect(runOf(repository, "SINCRONIZACAO_TITULOS")).toMatchObject({
      resultado: "SUCESSO",
      itensLidos: 0,
      modo: "COMPLETA",
    });
  });

  it("fails an incomplete receivable full load without changing anything", async () => {
    const { service, repository, mock } = setup(
      many(60, (index) => erpTitulo(index)),
    );
    // The ERP's total changes between the two pages.
    const real = mock.listTitulos.getMockImplementation();
    mock.listTitulos.mockImplementation(async (query, options) => {
      const answer = await real?.(query, options);
      if (answer === undefined) throw new Error("no answer");
      return query?.pagina === 2 ? { ...answer, total: 61 } : answer;
    });

    await service.runOnce();

    const run = runOf(repository, "SINCRONIZACAO_TITULOS");
    expect(run?.resultado).toBe("FALHA");
    expect(run?.detalhe).toMatch(/^Full load incomplete/);
    expect(run?.falha).toEqual({ tipo: "CARGA_INCOMPLETA" });
  });

  it("records an ERP failure on receivables without affecting clients and products", async () => {
    const { service, repository, mock, at } = setup();
    await service.runOnce();
    mock.listTitulos.mockRejectedValueOnce(new ErpIndisponivelError());
    at(T11);

    await service.runOnce();

    expect(runOf(repository, "SINCRONIZACAO_TITULOS")).toMatchObject({
      resultado: "FALHA",
      erros: 1,
    });
    expect(runOf(repository, "SINCRONIZACAO_CLIENTES")?.resultado).toBe(
      "SUCESSO",
    );
    expect(runOf(repository, "SINCRONIZACAO_PRODUTOS")?.resultado).toBe(
      "SUCESSO",
    );
    mock.listTitulos.mockClear();
    at(T12);
    await service.runOnce();
    expect(mock.listTitulos.mock.calls[0]?.[0]).toMatchObject({
      atualizadoDesde: "2026-11-27T09:55:00.000Z",
    });
  });
});

describe("receivable failure midway through the full load", () => {
  it("keeps the first page, fails only receivables, and repeats the full load next time", async () => {
    const { service, repository, mock, at } = setup(
      many(120, (index) => erpTitulo(index)),
    );
    const real = mock.listTitulos.getMockImplementation();
    if (real === undefined)
      throw new Error("simulated ERP without listTitulos");
    let failed = false;
    mock.listTitulos.mockImplementation((query, options) => {
      if (query?.pagina === 2 && !failed) {
        failed = true;
        return Promise.reject(new ErpIndisponivelError());
      }
      return real(query, options);
    });

    await service.runOnce();

    expect(repository.titulos.size).toBe(50);
    expect(repository.titulos.has(stored(900_001))).toBe(true);
    expect(repository.titulos.has(stored(900_050))).toBe(true);
    expect(repository.titulos.has(stored(900_051))).toBe(false);
    const titulos = runOf(repository, "SINCRONIZACAO_TITULOS");
    expect(titulos?.resultado).toBe("FALHA");
    expect(titulos?.detalhe).toMatch(/^ErpIndisponivelError/);
    expect(runOf(repository, "SINCRONIZACAO_CLIENTES")?.resultado).toBe(
      "SUCESSO",
    );
    expect(runOf(repository, "SINCRONIZACAO_PRODUTOS")?.resultado).toBe(
      "SUCESSO",
    );

    mock.listTitulos.mockClear();
    at(T11);
    await service.runOnce();

    expect(mock.listTitulos.mock.calls[0]?.[0]).toEqual({
      pagina: 1,
      tamanho: 50,
    });
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")).toMatchObject({
      resultado: "SUCESSO",
      modo: "COMPLETA",
      itensLidos: 120,
    });
    expect(repository.titulos.size).toBe(120);
  });
});

describe("safe detail of an unavailable ERP", () => {
  it.each([
    [
      new ErpIndisponivelError(undefined, {
        tipo: "INDISPONIVEL",
        erpStatus: 502,
      }),
      "ErpIndisponivelError (status 503, ERP status 502)",
    ],
    [
      new ErpIndisponivelError(undefined, {
        tipo: "CHAVE_RECUSADA",
        erpStatus: 401,
      }),
      "ErpIndisponivelError (status 503, cause CHAVE_RECUSADA)",
    ],
    [
      new ErpIndisponivelError(undefined, { tipo: "SEM_RESPOSTA" }),
      "ErpIndisponivelError (status 503, cause SEM_RESPOSTA)",
    ],
    [new ErpIndisponivelError(), "ErpIndisponivelError (status 503)"],
  ])("records the cause in the run detail (%#)", async (error, detalhe) => {
    const { service, repository, mock } = setup();
    mock.listTitulos.mockRejectedValueOnce(error);

    await service.runOnce();

    expect(runOf(repository, "SINCRONIZACAO_TITULOS")?.detalhe).toBe(detalhe);
  });

  it("keeps the ERP cause when the error has no HTTP status", async () => {
    const { service, repository, mock } = setup();
    const error = new ErpIndisponivelError(undefined, {
      tipo: "CHAVE_RECUSADA",
      erpStatus: 401,
    });
    Object.defineProperty(error, "status", { value: undefined });
    mock.listTitulos.mockRejectedValueOnce(error);

    await service.runOnce();

    expect(runOf(repository, "SINCRONIZACAO_TITULOS")?.detalhe).toBe(
      "ErpIndisponivelError (cause CHAVE_RECUSADA)",
    );
  });
});

describe("failure cause as fields", () => {
  it.each([
    [
      new ErpIndisponivelError(undefined, {
        tipo: "INDISPONIVEL",
        erpStatus: 502,
      }),
      { tipo: "ERP_INDISPONIVEL", causa: "INDISPONIVEL", erpStatus: 502 },
    ],
    [
      new ErpIndisponivelError(undefined, {
        tipo: "CHAVE_RECUSADA",
        erpStatus: 401,
      }),
      { tipo: "ERP_INDISPONIVEL", causa: "CHAVE_RECUSADA", erpStatus: 401 },
    ],
    [
      new ErpIndisponivelError(undefined, { tipo: "SEM_RESPOSTA" }),
      { tipo: "ERP_INDISPONIVEL", causa: "SEM_RESPOSTA" },
    ],
    [
      new ErpIndisponivelError(undefined, { tipo: "RESPOSTA_INVALIDA" }),
      { tipo: "ERP_INDISPONIVEL", causa: "RESPOSTA_INVALIDA" },
    ],
    [new ErpIndisponivelError(), { tipo: "ERP_INDISPONIVEL" }],
    [new ErpLimiteDeUsoError(), { tipo: "ERP_LIMITE_DE_USO" }],
    [
      new ErpRecusouError(400, undefined),
      { tipo: "ERP_RECUSOU", erpStatus: 400 },
    ],
    [prismaError("P2034"), { tipo: "ERRO_AO_GRAVAR" }],
    [new TypeError("boom"), { tipo: "INESPERADO" }],
  ])(
    "records the cause of a failed run in its report (%#)",
    async (error, falha) => {
      const { service, repository, mock } = setup();
      mock.listTitulos.mockRejectedValueOnce(error);

      await service.runOnce();

      expect(runOf(repository, "SINCRONIZACAO_TITULOS")?.falha).toEqual(falha);
      expect(runOf(repository, "SINCRONIZACAO_CLIENTES")?.falha).toBeNull();
    },
  );
});

describe("incremental start after a partial receivable run", () => {
  it("does not repeat the full load when a receivable can never be linked", async () => {
    const { service, repository, mock, at } = setup([
      erpTitulo(1),
      erpTitulo(2, { cliente: "C999" }),
    ]);
    await service.runOnce();
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")?.resultado).toBe(
      "PARCIAL",
    );
    mock.listTitulos.mockClear();
    at(T11);

    await service.runOnce();

    expect(mock.listTitulos.mock.calls[0]?.[0]).toEqual({
      pagina: 1,
      tamanho: 50,
      atualizadoDesde: "2026-11-27T09:55:00.000Z",
    });
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")?.modo).toBe(
      "INCREMENTAL",
    );
  });

  it("reads again a receivable skipped while the client run failed", async () => {
    const { service, repository, mock, state, at } = setup();
    await service.runOnce();
    const novo = "2026-11-27T10:30:00.000Z";
    state.clientes.push(erpCliente(4, { atualizadoEm: novo }));
    state.titulos.push(erpTitulo(2, { cliente: "C004", atualizadoEm: novo }));
    mock.listClientes.mockRejectedValueOnce(new ErpIndisponivelError());
    at(T11);
    await service.runOnce();
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")?.resultado).toBe(
      "PARCIAL",
    );
    mock.listTitulos.mockClear();
    at(T12);

    await service.runOnce();

    expect(mock.listTitulos.mock.calls[0]?.[0]).toMatchObject({
      atualizadoDesde: "2026-11-27T09:55:00.000Z",
    });
    expect(repository.titulos.has(stored(900_002))).toBe(true);
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")?.resultado).toBe(
      "SUCESSO",
    );
  });
});

describe("receivable dates", () => {
  it("stores the calendar day the ERP wrote and does not rewrite it on the next run", async () => {
    const { service, repository, at } = setup([
      erpTitulo(1, {
        emissao: "2026-03-01T00:00:00-03:00",
        vencimento: "2026-03-15T22:00:00-03:00",
        pagamento: "2026-03-14T23:30:00-03:00",
        atualizadoEm: "2026-11-27T10:30:00.000Z",
      }),
    ]);
    await service.runOnce();
    at(T11);

    await service.runOnce();

    expect(repository.titulos.get(stored(900_001))).toMatchObject({
      emissao: new Date("2026-03-01"),
      vencimento: new Date("2026-03-15"),
      pagamento: new Date("2026-03-14"),
    });
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")).toMatchObject({
      itensLidos: 1,
      itensAlterados: 0,
    });
  });
});

describe("receivable that cannot be linked", () => {
  it("skips a receivable whose client is not in the portal and writes the others", async () => {
    const { service, repository } = setup([
      erpTitulo(1),
      erpTitulo(2, { cliente: "C999", parcela: "1/2" }),
    ]);

    await service.runOnce();

    expect(repository.titulos.has(stored(900_001))).toBe(true);
    expect(repository.titulos.has(stored(900_002))).toBe(false);
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")).toMatchObject({
      resultado: "PARCIAL",
      erros: 1,
      pendencias: 1,
      itensIgnorados: [
        { codigo: "900002 1/2", motivo: "client not in the portal" },
      ],
    });
  });

  it("skips a receivable whose installment has no number", async () => {
    const { service, repository } = setup([
      erpTitulo(1),
      erpTitulo(2, { parcela: "única" }),
    ]);

    await service.runOnce();

    expect(repository.titulos.size).toBe(1);
    expect(runOf(repository, "SINCRONIZACAO_TITULOS")).toMatchObject({
      resultado: "PARCIAL",
      itensIgnorados: [
        { codigo: "900002 única", motivo: "invalid installment" },
      ],
    });
  });
});

describe("run rows and report", () => {
  it("opens three rows with the same start and reads nothing while the lock is held", async () => {
    const { service, repository, mock } = setup();

    await service.runOnce();
    expect(repository.runs.map((run) => [run.tipo, run.iniciouEm])).toEqual([
      ["SINCRONIZACAO_CLIENTES", T10],
      ["SINCRONIZACAO_PRODUTOS", T10],
      ["SINCRONIZACAO_TITULOS", T10],
    ]);

    repository.holdLock();
    mock.listTitulos.mockClear();
    await service.runOnce();
    expect(mock.listTitulos).not.toHaveBeenCalled();
  });

  it("records the load mode, the changed items, and the usage-limit waits of each type", async () => {
    const { service, repository, state, at } = setup();
    state.waits.titulos = [30, 30];

    await service.runOnce();

    expect(runOf(repository, "SINCRONIZACAO_TITULOS")).toMatchObject({
      resultado: "SUCESSO",
      modo: "COMPLETA",
      itensAlterados: 1,
      esperouPorLimite: true,
      segundosAguardandoLimite: 60,
    });
    expect(runOf(repository, "SINCRONIZACAO_CLIENTES")).toMatchObject({
      modo: "COMPLETA",
      itensAlterados: 3,
      esperouPorLimite: false,
      segundosAguardandoLimite: 0,
    });

    state.waits.clientes = [0.4];
    at(T11);
    await service.runOnce();
    expect(runOf(repository, "SINCRONIZACAO_CLIENTES")).toMatchObject({
      modo: "INCREMENTAL",
      itensAlterados: 0,
      esperouPorLimite: true,
      segundosAguardandoLimite: 1,
    });
  });
});

describe("status over three types", () => {
  it("uses the oldest successful end and returns each type's end", async () => {
    const { service, repository } = setup();
    await service.runOnce();
    const end = (tipo: SyncType, at: string) => {
      const run = runOf(repository, tipo);
      if (run) run.terminouEm = new Date(at);
    };
    end("SINCRONIZACAO_CLIENTES", "2026-11-27T10:05:00.000Z");
    end("SINCRONIZACAO_PRODUTOS", "2026-11-27T10:03:00.000Z");
    end("SINCRONIZACAO_TITULOS", "2026-11-27T10:07:00.000Z");

    await expect(service.status()).resolves.toEqual({
      ultimaSincronizacaoOk: new Date("2026-11-27T10:03:00.000Z"),
      ultimoResultado: "SUCESSO",
      ultimaSincronizacaoOkPorTipo: {
        clientes: new Date("2026-11-27T10:05:00.000Z"),
        produtos: new Date("2026-11-27T10:03:00.000Z"),
        titulos: new Date("2026-11-27T10:07:00.000Z"),
      },
    });
  });

  it("counts partial runs as synchronized and reports them", async () => {
    const { service, repository } = setup([erpTitulo(1, { cliente: "C999" })]);
    await service.runOnce();
    const end = (tipo: SyncType, at: string) => {
      const run = runOf(repository, tipo);
      if (run) run.terminouEm = new Date(at);
    };
    end("SINCRONIZACAO_CLIENTES", "2026-11-27T10:05:00.000Z");
    end("SINCRONIZACAO_PRODUTOS", "2026-11-27T10:03:00.000Z");
    end("SINCRONIZACAO_TITULOS", "2026-11-27T10:07:00.000Z");

    await expect(service.status()).resolves.toEqual({
      ultimaSincronizacaoOk: new Date("2026-11-27T10:03:00.000Z"),
      ultimoResultado: "PARCIAL",
      ultimaSincronizacaoOkPorTipo: {
        clientes: new Date("2026-11-27T10:05:00.000Z"),
        produtos: new Date("2026-11-27T10:03:00.000Z"),
        titulos: new Date("2026-11-27T10:07:00.000Z"),
      },
    });
  });

  it("is not synchronized while receivables never succeeded, and reports their failure", async () => {
    const { service, mock } = setup();
    mock.listTitulos.mockRejectedValueOnce(new ErpIndisponivelError());

    await service.runOnce();

    await expect(service.status()).resolves.toEqual({
      ultimaSincronizacaoOk: null,
      ultimoResultado: "FALHA",
      ultimaSincronizacaoOkPorTipo: {
        clientes: T10,
        produtos: T10,
        titulos: null,
      },
    });
  });
});

describe("run list", () => {
  it("lists the cycles newest first, 20 per page, with their texts", async () => {
    const { service, at } = setup();
    await service.runOnce();
    at(T11);
    await service.runOnce();

    const page = await service.listRuns(1);

    expect(page).toMatchObject({ total: 2, pagina: 1, tamanhoPagina: 20 });
    expect(page.itens.map((item) => item.iniciouEm)).toEqual([T11, T10]);
    expect(page.itens[1]).toEqual({
      iniciouEm: T10,
      tipo: "Carga completa · clientes, produtos, títulos",
      resultado: "SUCESSO",
      resultadoTexto: "OK",
      detalhe: "6 lidos · 6 alterados",
    });
    expect(page.itens[0]).toMatchObject({
      tipo: "Incremental · clientes, produtos, títulos",
    });
  });
});
