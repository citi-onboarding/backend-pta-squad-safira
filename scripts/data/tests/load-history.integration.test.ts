import { execFileSync } from "node:child_process";

import {
  GenericContainer,
  type StartedTestContainer,
  Wait,
} from "testcontainers";
import { afterAll, assert, beforeAll, describe, expect, it, vi } from "vitest";

import {
  createDatabase,
  type Database,
} from "../../../src/shared/database/create-database.js";
import { loadHistory } from "../load-history.js";
import {
  clientRow,
  orderRow,
  receivableRow,
  sheetsOf,
} from "./spreadsheet-fixtures.js";

let container: StartedTestContainer | undefined;
let database: Database | undefined;

const erpDate = new Date("2026-11-28T12:00:00Z");
const pastDate = new Date("2025-02-03T00:00:00Z");

describe("legacy history load with PostgreSQL", () => {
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
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: "pipe",
      },
    );
    database = createDatabase(databaseUrl);
    await database.cliente.create({
      data: {
        codigoErp: "C0001",
        razaoSocial: "Életrica Exemplo SA",
        cnpj: "11222333000181",
        cidade: "Recife",
        uf: "PE",
        segmento: "Retail",
        codigoVendedor: "V001",
        limiteCreditoCentavos: 500_000,
        status: "ATIVO",
        atualizadoNoErpEm: erpDate,
      },
    });
    await database.produto.create({
      data: {
        codigoErp: "P00010",
        descricao: "Test product",
        categoria: "Cable",
        unidade: "M",
        precoTabelaCentavos: 300,
        ativo: true,
        atualizadoNoErpEm: erpDate,
      },
    });
  });

  afterAll(async () => {
    try {
      await database?.$disconnect();
    } finally {
      await container?.stop();
    }
  });

  it("keeps ERP records and records two balanced runs without duplicating historical rows", async () => {
    assert(database);
    const cliente = await database.cliente.findUniqueOrThrow({
      where: { codigoErp: "C0001" },
    });
    const produto = await database.produto.findUniqueOrThrow({
      where: { codigoErp: "P00010" },
    });
    const erpReceivable = await database.titulo.create({
      data: {
        numero: "100001",
        parcela: 1,
        clienteId: cliente.id,
        pedidoErp: "1001",
        valorCentavos: 123_456,
        emissao: pastDate,
        vencimento: pastDate,
        status: "VENCIDO",
        origem: "ERP",
        atualizadoNoErpEm: erpDate,
      },
    });
    const originalName = "  eletrica  exemplo SA  ";
    const spreadsheets = sheetsOf({
      clientes: [clientRow(), null],
      pedidos: [
        orderRow({ Cliente: originalName, Status: "Cancelado", Qtd: "10 m" }),
        orderRow({ "Nº Pedido": 1002, Cliente: "Unmatched Example" }),
        orderRow({ "Nº Pedido": 1003, Qtd: "10 cx" }),
      ],
      titulos: [
        receivableRow(),
        receivableRow({ parcela: "2/2", id_cliente: null }),
        receivableRow({ id_titulo: "100002", status: "Estornado" }),
        receivableRow({ id_titulo: "100003" }),
        receivableRow({ id_titulo: "100003", valor: "99,00" }),
      ],
    });
    const findErpOrder = vi.fn(() => Promise.resolve(null));
    const options = { database, spreadsheets, findErpOrder };
    const first = await loadHistory(options);
    const second = await loadHistory(options);

    expect(second).toEqual(first);
    expect(findErpOrder).not.toHaveBeenCalled();
    expect(await database.cliente.count()).toBe(1);
    const orders = await database.pedidoHistorico.findMany();
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      numero: "1001",
      linha: 1,
      clienteId: cliente.id,
      produtoId: produto.id,
      clienteNomeOriginal: originalName,
      quantidade: 10,
      cancelado: true,
    });
    const receivables = await database.titulo.findMany({
      orderBy: { parcela: "asc" },
    });
    expect(receivables).toHaveLength(2);
    expect(receivables[0]).toEqual(erpReceivable);
    expect(receivables[1]).toMatchObject({
      numero: "100001",
      parcela: 2,
      clienteId: cliente.id,
      origem: "PLANILHA",
      atualizadoNoErpEm: null,
    });
    const records = await database.registroSincronizacao.findMany({
      where: { tipo: "CARGA_HISTORICO" },
    });
    expect(records).toHaveLength(2);
    for (const record of records) {
      expect(record).toMatchObject({ itensLidos: 9, erros: 0, pendencias: 3 });
      expect(record.relatorio).toEqual(first);
    }
    expect(first.totais).toMatchObject({
      lidas: 9,
      carregadas: 2,
      descartadas: 4,
      pendentes: 3,
    });

    const clientes = first.arquivos.find(
      (file) => file.arquivo === spreadsheets.clientes.file,
    );
    expect(clientes).toMatchObject({
      lidas: 1,
      carregadas: 0,
      descartadas: 1,
      pendentes: 0,
      descartes: [
        {
          motivo: "cliente já existe no ERP",
          celulas: {
            "Razão Social": { kind: "text", value: "Construtora Exemplo Ltda" },
          },
        },
      ],
    });
    const pedidos = first.arquivos.find(
      (file) => file.arquivo === spreadsheets.pedidos.file,
    );
    assert(pedidos);
    expect(pedidos).toMatchObject({
      lidas: 3,
      carregadas: 1,
      descartadas: 0,
      pendentes: 2,
    });
    expect(pedidos.correcoes.map((row) => row.problema)).toContain(
      "quantity written with a unit",
    );
    expect(pedidos.pendencias[0]).toMatchObject({
      celulas: { Cliente: { kind: "text", value: "Unmatched Example" } },
    });
    expect(pedidos.pendencias[0]?.motivos).not.toHaveLength(0);

    const titulos = first.arquivos.find(
      (file) => file.arquivo === spreadsheets.titulos.file,
    );
    assert(titulos);
    expect(titulos).toMatchObject({
      lidas: 5,
      carregadas: 1,
      descartadas: 3,
      pendentes: 1,
    });
    expect(titulos.descartes.map((row) => row.motivo)).toEqual([
      "título já existe no ERP",
      "reversed receivable",
      "divergent duplicate",
    ]);
    expect(titulos.descartes[1]).toMatchObject({
      celulas: { id_titulo: { kind: "text", value: "100002" } },
    });
    expect(titulos.descartes[2]).toMatchObject({
      duplicataDe: { arquivo: spreadsheets.titulos.file, linhaPlanilha: 5 },
      celulas: { valor: { kind: "text", value: "99,00" } },
    });
  });

  it("keeps an ERP receivable inserted after matching data is read", async () => {
    const testDatabase = database;
    assert(testDatabase);
    const cliente = await testDatabase.cliente.findUniqueOrThrow({
      where: { codigoErp: "C0001" },
    });
    const spreadsheets = sheetsOf({
      pedidos: [
        orderRow({ "Nº Pedido": 3001 }),
        orderRow({ "Nº Pedido": 3001, Qtd: 12 }),
      ],
      titulos: [receivableRow({ id_titulo: "300001" })],
    });
    const findErpOrder = vi.fn(async () => {
      await testDatabase.titulo.create({
        data: {
          numero: "300001",
          parcela: 1,
          clienteId: cliente.id,
          pedidoErp: "3001",
          valorCentavos: 123_456,
          emissao: pastDate,
          vencimento: pastDate,
          status: "VENCIDO",
          origem: "ERP",
          atualizadoNoErpEm: erpDate,
        },
      });
      return null;
    });

    const report = await loadHistory({
      database: testDatabase,
      spreadsheets,
      findErpOrder,
    });

    expect(findErpOrder).toHaveBeenCalledExactlyOnceWith(3001);
    expect(
      await testDatabase.titulo.findUniqueOrThrow({
        where: { numero_parcela: { numero: "300001", parcela: 1 } },
      }),
    ).toMatchObject({ origem: "ERP", valorCentavos: 123_456 });
    const titlesReport = report.arquivos.find(
      ({ arquivo }) => arquivo === spreadsheets.titulos.file,
    );
    expect(titlesReport).toMatchObject({
      lidas: 1,
      carregadas: 0,
      descartadas: 1,
      pendentes: 0,
      descartes: [{ motivo: "título já existe no ERP" }],
    });
  });

  it("stops before writing on an ERP failure while fetching a divergent order", async () => {
    assert(database);
    const orderCount = await database.pedidoHistorico.count();
    const receiptCount = await database.titulo.count();
    const findErpOrder = vi.fn(() =>
      Promise.reject(new Error("external system refused the call")),
    );
    const spreadsheets = sheetsOf({
      pedidos: [
        orderRow({ "Nº Pedido": 2001 }),
        orderRow({ "Nº Pedido": 2002 }),
        orderRow({ "Nº Pedido": 2002, Qtd: 13 }),
      ],
      titulos: [receivableRow({ id_titulo: "200001" })],
    });

    await expect(
      loadHistory({ database, spreadsheets, findErpOrder }),
    ).rejects.toThrow();
    expect(findErpOrder).toHaveBeenCalledExactlyOnceWith(2002);
    expect(await database.pedidoHistorico.count()).toBe(orderCount);
    expect(await database.titulo.count()).toBe(receiptCount);
  });
});
