import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../shared/database/create-database.js";
import type {
  ResultadoRegistro,
  TipoRegistro,
} from "../../shared/database/generated/enums.js";
import { ErpIndisponivelError } from "../../shared/erp/erp-client.service.js";
import { PrismaSyncRepository } from "./sync.repository.js";
import {
  ClienteDataConflictError,
  SyncService,
  toClienteData,
} from "./sync.service.js";
import {
  erpCliente,
  erpProduto,
  erpTitulo,
  many,
  simulatedErp,
} from "./sync-test-doubles.js";

const T10 = new Date("2026-11-27T10:00:00.000Z");
const T11 = new Date("2026-11-27T11:00:00.000Z");
const MINUTE = 60_000;

let container: StartedTestContainer;
let database: Database;

function service(
  erp: ReturnType<typeof simulatedErp>,
  now: () => Date = () => T10,
) {
  return new SyncService({
    erpClient: erp.erpClient,
    repository: new PrismaSyncRepository(database),
    now,
  });
}

function fullErp(atualizadoEm = "2026-11-01T08:00:00.000Z") {
  return simulatedErp({
    clientes: many(120, (index) => erpCliente(index, { atualizadoEm })),
    produtos: many(60, (index) => erpProduto(index, { atualizadoEm })),
  });
}

describe("client and product sync with PostgreSQL", () => {
  beforeAll(async () => {
    container = await new GenericContainer("postgres:17-alpine")
      .withEnvironment({
        POSTGRES_USER: "postgres",
        POSTGRES_PASSWORD: "postgres",
        POSTGRES_DB: "integration",
      })
      .withExposedPorts(5432)
      .withWaitStrategy(
        Wait.forLogMessage(/database system is ready to accept connections/),
      )
      .start();
    const databaseUrl = `postgresql://postgres:postgres@${container.getHost()}:${String(container.getMappedPort(5432))}/integration`;
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: "pipe",
      },
    );
    const { createDatabase } =
      await import("../../shared/database/create-database.js");
    database = createDatabase(databaseUrl);
  });

  beforeEach(async () => {
    await database.registroSincronizacao.deleteMany();
    await database.titulo.deleteMany();
    await database.cliente.deleteMany();
    await database.produto.deleteMany();
  });

  afterAll(async () => {
    await database.$disconnect();
    await container.stop();
  });

  it("populates clients and products with the ERP values on the full load", async () => {
    await service(fullErp()).runOnce();

    await expect(database.cliente.count()).resolves.toBe(120);
    await expect(database.produto.count()).resolves.toBe(60);
    await expect(
      database.cliente.findUniqueOrThrow({ where: { codigoErp: "C001" } }),
    ).resolves.toMatchObject({
      razaoSocial: "Cliente C001 Ltda",
      cnpj: "10000000000001",
      uf: "PE",
      codigoVendedor: "V01",
      limiteCreditoCentavos: 100_001,
      status: "ATIVO",
    });
    await expect(
      database.produto.findUniqueOrThrow({ where: { codigoErp: "P001" } }),
    ).resolves.toMatchObject({ precoTabelaCentavos: 1_001, ativo: true });
  });

  it("keeps the same rows when the same data comes twice", async () => {
    // Updated after both starts, so the incremental run brings every item again.
    const erp = fullErp("2026-11-27T12:00:00.000Z");
    await service(erp, () => T10).runOnce();
    const before = await database.cliente.findMany({
      orderBy: { codigoErp: "asc" },
    });

    await service(erp, () => T11).runOnce();

    await expect(database.cliente.count()).resolves.toBe(120);
    await expect(database.produto.count()).resolves.toBe(60);
    const after = await database.cliente.findMany({
      orderBy: { codigoErp: "asc" },
    });
    expect(after.map((row) => [row.id, row.atualizadoEm])).toEqual(
      before.map((row) => [row.id, row.atualizadoEm]),
    );
    const latest = await database.registroSincronizacao.findFirstOrThrow({
      where: { tipo: "SINCRONIZACAO_CLIENTES" },
      orderBy: { iniciouEm: "desc" },
    });
    expect(latest).toMatchObject({
      resultado: "SUCESSO",
      itensLidos: 120,
      relatorio: { itensIgnorados: [] },
    });
  });

  it("makes items missing from the full load inactive without deleting them", async () => {
    await database.cliente.create({
      data: {
        codigoErp: "C999",
        razaoSocial: "Cliente antigo",
        cnpj: "99999999000199",
        cidade: "Recife",
        uf: "PE",
        segmento: "Revenda",
        codigoVendedor: "V02",
        limiteCreditoCentavos: 1,
        status: "ATIVO",
        atualizadoNoErpEm: new Date("2026-01-01T00:00:00.000Z"),
      },
    });

    await service(fullErp()).runOnce();

    await expect(
      database.cliente.findUniqueOrThrow({ where: { codigoErp: "C999" } }),
    ).resolves.toMatchObject({ status: "INATIVO" });
  });

  it("records each run with type, start, end, result, counts, and the report", async () => {
    await service(fullErp()).runOnce();

    const rows = await database.registroSincronizacao.findMany({
      orderBy: { tipo: "asc" },
    });
    const report = (itensAlterados: number) => ({
      itensIgnorados: [],
      modo: "COMPLETA",
      itensAlterados,
      esperouPorLimite: false,
      segundosAguardandoLimite: 0,
    });
    expect(rows).toEqual([
      expect.objectContaining({
        tipo: "SINCRONIZACAO_CLIENTES",
        iniciouEm: T10,
        terminouEm: T10,
        resultado: "SUCESSO",
        itensLidos: 120,
        erros: 0,
        detalhe: null,
        relatorio: report(120),
      }),
      expect.objectContaining({
        tipo: "SINCRONIZACAO_PRODUTOS",
        resultado: "SUCESSO",
        itensLidos: 60,
        relatorio: report(60),
      }),
      expect.objectContaining({
        tipo: "SINCRONIZACAO_TITULOS",
        iniciouEm: T10,
        resultado: "SUCESSO",
        itensLidos: 0,
        relatorio: report(0),
      }),
    ]);
    await expect(service(fullErp()).status()).resolves.toEqual({
      ultimaSincronizacaoOk: T10,
      ultimoResultado: "SUCESSO",
      ultimaSincronizacaoOkPorTipo: {
        clientes: T10,
        produtos: T10,
        titulos: T10,
      },
    });
  });

  it("lets only one of two simultaneous runs read the ERP", async () => {
    const results = await Promise.all([
      service(fullErp()).runOnce(),
      service(fullErp()).runOnce(),
    ]);

    expect(results.map((result) => result.skipped).sort()).toEqual([
      false,
      true,
    ]);
    await expect(database.registroSincronizacao.count()).resolves.toBe(3);
    await expect(database.cliente.count()).resolves.toBe(120);
  });

  it("skips while a recent run is in progress", async () => {
    await database.registroSincronizacao.create({
      data: {
        tipo: "SINCRONIZACAO_CLIENTES",
        iniciouEm: new Date(T10.getTime() - 5 * MINUTE),
        resultado: "EM_ANDAMENTO",
      },
    });

    await expect(service(fullErp()).runOnce()).resolves.toEqual({
      skipped: true,
    });
    await expect(database.cliente.count()).resolves.toBe(0);
  });

  it("closes a run left in progress for more than 30 minutes and runs", async () => {
    const abandoned = await database.registroSincronizacao.create({
      data: {
        tipo: "SINCRONIZACAO_CLIENTES",
        iniciouEm: new Date(T10.getTime() - 31 * MINUTE),
        resultado: "EM_ANDAMENTO",
      },
    });

    await expect(service(fullErp()).runOnce()).resolves.toEqual({
      skipped: false,
    });

    await expect(
      database.registroSincronizacao.findUniqueOrThrow({
        where: { id: abandoned.id },
      }),
    ).resolves.toMatchObject({
      resultado: "FALHA",
      erros: 1,
      relatorio: { falha: { tipo: "EXECUCAO_INTERROMPIDA" } },
    });
    await expect(database.cliente.count()).resolves.toBe(120);
  });

  it("skips a client with a CNPJ already in use and keeps every other one, run after run", async () => {
    // Changed after every run below, so the ERP sends them again each time.
    const later = { atualizadoEm: "2026-11-27T13:00:00.000Z" };
    const clientes = many(120, (index) => erpCliente(index, later));
    clientes[1] = erpCliente(2, { ...later, cnpj: erpCliente(1).cnpj });
    const erp = simulatedErp({ clientes, produtos: [erpProduto(1)] });

    for (const moment of [T10, T11]) {
      await service(erp, () => moment).runOnce();
    }

    await expect(database.cliente.count()).resolves.toBe(119);
    const runs = await database.registroSincronizacao.findMany({
      where: { tipo: "SINCRONIZACAO_CLIENTES" },
      orderBy: { iniciouEm: "asc" },
    });
    expect(runs).toEqual([
      expect.objectContaining({
        resultado: "PARCIAL",
        itensLidos: 120,
        erros: 1,
        pendencias: 1,
        relatorio: expect.objectContaining({
          itensIgnorados: [
            { codigo: "C002", motivo: "PrismaClientKnownRequestError P2002" },
          ],
        }) as unknown,
      }),
      expect.objectContaining({ resultado: "PARCIAL" }),
    ]);
    // No client run ended SUCESSO: both were full loads. Both read every
    // page, so the status bar still shows the date (PARCIAL counts).
    expect(
      erp.mock.listClientes.mock.calls.every(
        ([query]) => query?.atualizadoDesde === undefined,
      ),
    ).toBe(true);
    await expect(service(erp, () => T11).status()).resolves.toMatchObject({
      ultimaSincronizacaoOk: expect.any(Date) as unknown,
      ultimoResultado: "PARCIAL",
    });
  });

  it("refuses an on-demand write while a run is in progress", async () => {
    await database.registroSincronizacao.create({
      data: {
        tipo: "SINCRONIZACAO_CLIENTES",
        iniciouEm: T10,
        resultado: "EM_ANDAMENTO",
      },
    });
    const repository = new PrismaSyncRepository(database);

    await expect(
      repository.saveClienteOnDemand(toClienteData(erpCliente(1)), T10),
    ).resolves.toBe(false);
    await expect(database.cliente.count()).resolves.toBe(0);
  });

  it("refuses an on-demand sync whose CNPJ belongs to another client and writes nothing", async () => {
    await service(fullErp()).runOnce();
    const before = await database.cliente.findUniqueOrThrow({
      where: { codigoErp: "C002" },
    });
    const erp = simulatedErp({
      clientes: [erpCliente(2, { cnpj: erpCliente(1).cnpj })],
      produtos: [],
    });

    await expect(
      service(erp, () => T11).syncCliente("C002"),
    ).rejects.toBeInstanceOf(ClienteDataConflictError);
    await expect(
      database.cliente.findUniqueOrThrow({ where: { codigoErp: "C002" } }),
    ).resolves.toEqual(before);
  });

  it("makes one client inactive", async () => {
    await service(fullErp()).runOnce();

    await expect(
      new PrismaSyncRepository(database).deactivateClienteOnDemand("C001", T10),
    ).resolves.toBe(true);
    await expect(
      database.cliente.findUniqueOrThrow({ where: { codigoErp: "C001" } }),
    ).resolves.toMatchObject({ status: "INATIVO" });
  });

  it("writes receivables by number and installment, takes over a spreadsheet row, and stores a payment", async () => {
    const erp = simulatedErp({
      clientes: many(3, (index) => erpCliente(index)),
      titulos: [
        erpTitulo(1, { parcela: "1/3" }),
        erpTitulo(1, { parcela: "2/3" }),
        erpTitulo(2, { cliente: "C002" }),
      ],
    });
    await service(erp).runOnce();
    const cliente = await database.cliente.findUniqueOrThrow({
      where: { codigoErp: "C001" },
    });
    // A spreadsheet receivable with the same key as an ERP one coming next.
    await database.titulo.create({
      data: {
        numero: "900003",
        parcela: 1,
        clienteId: cliente.id,
        pedidoErp: "70003",
        valorCentavos: 1,
        emissao: new Date("2026-10-05"),
        vencimento: new Date("2026-11-04"),
        status: "EM_ABERTO",
        origem: "PLANILHA",
      },
    });
    erp.state.titulos[0] = erpTitulo(1, {
      parcela: "1/3",
      status: "PAGO",
      pagamento: "2026-11-20",
      atualizadoEm: "2026-11-27T10:30:00.000Z",
    });
    erp.state.titulos.push(
      erpTitulo(3, { atualizadoEm: "2026-11-27T10:30:00.000Z" }),
    );

    await service(erp, () => T11).runOnce();

    await expect(database.titulo.count()).resolves.toBe(4);
    await expect(
      database.titulo.findUniqueOrThrow({
        where: { numero_parcela: { numero: "900001", parcela: 1 } },
      }),
    ).resolves.toMatchObject({
      clienteId: cliente.id,
      pedidoErp: "70001",
      status: "PAGO",
      pagamento: new Date("2026-11-20"),
      origem: "ERP",
    });
    await expect(
      database.titulo.findUniqueOrThrow({
        where: { numero_parcela: { numero: "900003", parcela: 1 } },
      }),
    ).resolves.toMatchObject({ origem: "ERP", valorCentavos: 10_003 });
    await expect(
      database.titulo.count({
        where: { clienteId: cliente.id, status: { not: "PAGO" } },
      }),
    ).resolves.toBe(2);
  });

  it("lists scheduled cycles newest first, 20 per page, without history loads", async () => {
    for (let index = 0; index < 22; index += 1) {
      await service(
        fullErp(),
        () => new Date(T10.getTime() + index * MINUTE),
      ).runOnce();
    }
    await database.registroSincronizacao.create({
      data: {
        tipo: "CARGA_HISTORICO",
        iniciouEm: new Date(T10.getTime() + 60 * MINUTE),
        resultado: "SUCESSO",
      },
    });
    const repository = new PrismaSyncRepository(database);

    const first = await repository.listCycles(1, 20);
    const second = await repository.listCycles(2, 20);

    expect(first.total).toBe(22);
    expect(first.ciclos).toHaveLength(20);
    expect(first.ciclos[0]?.map((row) => row.tipo).sort()).toEqual([
      "SINCRONIZACAO_CLIENTES",
      "SINCRONIZACAO_PRODUTOS",
      "SINCRONIZACAO_TITULOS",
    ]);
    expect(first.ciclos[0]?.[0]?.iniciouEm).toEqual(
      new Date(T10.getTime() + 21 * MINUTE),
    );
    expect(second.ciclos.map((cycle) => cycle[0]?.iniciouEm)).toEqual([
      new Date(T10.getTime() + MINUTE),
      T10,
    ]);
    expect(first.primeiroSucesso).toEqual({
      SINCRONIZACAO_CLIENTES: T10,
      SINCRONIZACAO_PRODUTOS: T10,
      SINCRONIZACAO_TITULOS: T10,
    });
  });
  async function run(
    tipo: TipoRegistro,
    iniciouEm: Date,
    resultado: ResultadoRegistro,
    terminouEm: Date | null = null,
  ) {
    await database.registroSincronizacao.create({
      data: { tipo, iniciouEm, resultado, terminouEm },
    });
  }

  it("moves the receivable start only when the cycle's client run read every page", async () => {
    const repository = new PrismaSyncRepository(database);
    await expect(repository.lastReceivableStart()).resolves.toBeNull();
    await run("SINCRONIZACAO_CLIENTES", T10, "PARCIAL");
    await run("SINCRONIZACAO_TITULOS", T10, "PARCIAL");
    await run("SINCRONIZACAO_CLIENTES", T11, "FALHA");
    await run("SINCRONIZACAO_TITULOS", T11, "SUCESSO");
    const t12 = new Date(T11.getTime() + 60 * MINUTE);
    await run("SINCRONIZACAO_CLIENTES", t12, "SUCESSO");
    await run("SINCRONIZACAO_TITULOS", t12, "FALHA");

    await expect(repository.lastReceivableStart()).resolves.toEqual(T10);
  });

  it("counts partial runs as complete in the status", async () => {
    const at = (minutes: number) => new Date(T10.getTime() + minutes * MINUTE);
    await run("SINCRONIZACAO_CLIENTES", T10, "SUCESSO", at(5));
    await run("SINCRONIZACAO_PRODUTOS", T10, "SUCESSO", at(3));
    await run("SINCRONIZACAO_TITULOS", T10, "PARCIAL", at(7));
    await run("SINCRONIZACAO_TITULOS", T11, "FALHA", at(65));

    await expect(
      new PrismaSyncRepository(database).statusSnapshot(),
    ).resolves.toEqual({
      clientes: { latestResult: "SUCESSO", lastCompleteEnd: at(5) },
      produtos: { latestResult: "SUCESSO", lastCompleteEnd: at(3) },
      titulos: { latestResult: "FALHA", lastCompleteEnd: at(7) },
    });
  });

  it("stores the receivable's calendar day and does not rewrite it", async () => {
    const erp = simulatedErp({
      clientes: [erpCliente(1)],
      titulos: [
        erpTitulo(1, {
          emissao: "2026-03-01T00:00:00-03:00",
          vencimento: "2026-03-15T22:00:00-03:00",
          pagamento: "2026-03-14T23:30:00-03:00",
          atualizadoEm: "2026-11-27T10:30:00.000Z",
        }),
      ],
    });
    await service(erp).runOnce();

    await service(erp, () => T11).runOnce();

    await expect(
      database.titulo.findUniqueOrThrow({
        where: { numero_parcela: { numero: "900001", parcela: 1 } },
      }),
    ).resolves.toMatchObject({
      emissao: new Date("2026-03-01"),
      vencimento: new Date("2026-03-15"),
      pagamento: new Date("2026-03-14"),
    });
    await expect(
      database.registroSincronizacao.findFirstOrThrow({
        where: { tipo: "SINCRONIZACAO_TITULOS", iniciouEm: T11 },
      }),
    ).resolves.toMatchObject({
      itensLidos: 1,
      relatorio: { itensAlterados: 0 },
    });
  });

  it("records the failure cause as fields in the report", async () => {
    const erp = fullErp();
    erp.mock.listTitulos.mockRejectedValueOnce(
      new ErpIndisponivelError(undefined, {
        tipo: "CHAVE_RECUSADA",
        erpStatus: 401,
      }),
    );

    await service(erp).runOnce();

    await expect(
      database.registroSincronizacao.findFirstOrThrow({
        where: { tipo: "SINCRONIZACAO_TITULOS" },
      }),
    ).resolves.toMatchObject({
      resultado: "FALHA",
      relatorio: {
        falha: {
          tipo: "ERP_INDISPONIVEL",
          causa: "CHAVE_RECUSADA",
          erpStatus: 401,
        },
      },
    });
  });

  it("counts the stored receivables a full load did not bring", async () => {
    const erp = simulatedErp({
      clientes: [erpCliente(1)],
      titulos: [
        erpTitulo(1, { parcela: "1/2" }),
        erpTitulo(1, { parcela: "2/2" }),
        erpTitulo(2),
      ],
    });
    await service(erp).runOnce();
    const repository = new PrismaSyncRepository(database);

    await expect(
      repository.countTitulosExcept([
        { numero: "900001", parcela: 2 },
        { numero: "900002", parcela: 1 },
        { numero: "123", parcela: 1 },
      ]),
    ).resolves.toBe(1);
    await expect(repository.countTitulosExcept([])).resolves.toBe(3);
  });
});
