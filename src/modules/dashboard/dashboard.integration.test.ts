import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Environment } from "../../shared/config/env.js";
import { listOverdueReceivables } from "../../shared/credit/available-credit.js";
import type { Database } from "../../shared/database/create-database.js";
import type { Papel } from "../../shared/database/generated/enums.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { hashPassword } from "../../shared/security/password.js";

let container: StartedTestContainer;
let database: Database;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const password = "integration-password";
const users = {
  fernanda: {
    nome: "Fernanda",
    email: "fernanda@distrilux.com.br",
    papel: "GERENTE",
    codigoVendedor: null,
    ativo: true,
  },
  sergio: {
    nome: "Sérgio",
    email: "sergio@distrilux.com.br",
    papel: "FINANCEIRO",
    codigoVendedor: null,
    ativo: true,
  },
  patricia: {
    nome: "Patrícia Lins",
    email: "patricia@distrilux.com.br",
    papel: "VENDEDOR",
    codigoVendedor: "Patrícia Lins",
    ativo: true,
  },
  carlos: {
    nome: "Carlos Souza",
    email: "carlos@distrilux.com.br",
    papel: "VENDEDOR",
    codigoVendedor: "Carlos Souza",
    ativo: false,
  },
  // A manager who also has a salesperson code: not a salesperson name.
  renata: {
    nome: "Renata Alves",
    email: "renata@distrilux.com.br",
    papel: "GERENTE",
    codigoVendedor: "Renata Alves",
    ativo: true,
  },
  lucas: {
    nome: "Lucas",
    email: "lucas@distrilux.com.br",
    papel: "ADMINISTRADOR",
    codigoVendedor: null,
    ativo: true,
  },
} satisfies Record<
  string,
  {
    nome: string;
    email: string;
    papel: Papel;
    codigoVendedor: string | null;
    ativo: boolean;
  }
>;

// Dates relative to today in Recife, so the overdue receivables do not
// depend on when the test runs.
function recifeToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Recife",
  }).format(new Date());
}

function recifeDate(offsetInDays: number): Date {
  const date = new Date(`${recifeToday()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetInDays);
  return date;
}

function day(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

async function signInAs(user: keyof typeof users) {
  const agent = request.agent(app);
  await agent
    .post("/auth/login")
    .send({ email: users[user].email, senha: password })
    .expect(200);
  return agent;
}

const clientDefaults = {
  cidade: "Recife",
  segmento: "Construtora",
  status: "ATIVO" as const,
  limiteCreditoCentavos: 5_000_000,
  atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
};

const ids: Record<"alfa" | "beta" | "casa" | "delta" | "eco", string> = {
  alfa: "",
  beta: "",
  casa: "",
  delta: "",
  eco: "",
};

describe("sales dashboard with PostgreSQL", () => {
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
    const { createApp } = await import("../../app/create-app.js");
    database = createDatabase(databaseUrl);

    const senhaHash = await hashPassword(password);
    await database.usuario.createMany({
      data: Object.values(users).map((user) => ({ ...user, senhaHash })),
    });

    const clients = [
      ["alfa", "C9101", "Alfa Materiais Ltda", "Patrícia Lins", "PE"],
      ["beta", "C9102", "Beta Elétrica ME", "Patrícia Lins", "PB"],
      ["casa", "C9103", "Casa do Cabo SA", "Carlos Souza", "PE"],
      ["delta", "C9104", "Delta Construções Ltda", "Carlos Souza", "PE"],
      ["eco", "C9105", "Eco Luz Comércio Ltda", "Renata Alves", "BA"],
    ] as const;
    for (const [key, codigoErp, razaoSocial, codigoVendedor, uf] of clients) {
      const client = await database.cliente.create({
        data: {
          ...clientDefaults,
          codigoErp,
          razaoSocial,
          cnpj: `11222333${codigoErp.slice(1)}00`,
          codigoVendedor,
          uf,
        },
      });
      ids[key] = client.id;
    }

    // Week of 2026-10-01: Monday 2026-09-28 to Sunday 2026-10-04.
    const notDueYet = recifeDate(60);
    await database.titulo.createMany({
      data: [
        // Spreadsheet receivable, paid: never a sale, because the spreadsheet
        // orders cover its period.
        {
          numero: "PL-0930",
          parcela: 1,
          clienteId: ids.alfa,
          pedidoErp: "PL-1",
          valorCentavos: 100_000,
          emissao: day("2026-09-30"),
          vencimento: day("2026-10-30"),
          pagamento: day("2026-10-29"),
          status: "PAGO",
          origem: "PLANILHA",
        },
        // ERP from 2026-10-01, open.
        {
          numero: "NF-1001",
          parcela: 1,
          clienteId: ids.alfa,
          pedidoErp: "PE-1",
          valorCentavos: 200_000,
          emissao: day("2026-10-01"),
          vencimento: notDueYet,
          status: "EM_ABERTO",
          origem: "ERP",
        },
        // ERP on the Sunday that closes the week, paid.
        {
          numero: "NF-1004",
          parcela: 1,
          clienteId: ids.casa,
          pedidoErp: "PE-2",
          valorCentavos: 30_000,
          emissao: day("2026-10-04"),
          vencimento: day("2026-10-20"),
          pagamento: day("2026-10-19"),
          status: "PAGO",
          origem: "ERP",
        },
        // Client of a manager's code, paid.
        {
          numero: "NF-1003",
          parcela: 1,
          clienteId: ids.eco,
          pedidoErp: "PE-3",
          valorCentavos: 20_000,
          emissao: day("2026-10-03"),
          vencimento: day("2026-10-25"),
          pagamento: day("2026-10-24"),
          status: "PAGO",
          origem: "ERP",
        },
        // Next Monday: outside the week.
        {
          numero: "NF-1005",
          parcela: 1,
          clienteId: ids.alfa,
          pedidoErp: "PE-4",
          valorCentavos: 999_999,
          emissao: day("2026-10-05"),
          vencimento: day("2026-10-25"),
          pagamento: day("2026-10-24"),
          status: "PAGO",
          origem: "ERP",
        },
        // ERP on the Sunday before: the previous week (2026-09-21 to
        // 2026-09-27).
        {
          numero: "NF-0927",
          parcela: 1,
          clienteId: ids.alfa,
          pedidoErp: "PE-6",
          valorCentavos: 140_000,
          emissao: day("2026-09-27"),
          vencimento: day("2026-10-27"),
          pagamento: day("2026-10-26"),
          status: "PAGO",
          origem: "ERP",
        },
      ],
    });
    // A spreadsheet receivable that the ERP later rewrote with the same
    // number and installment (BACK-04): it exists once, and counts as ERP.
    await database.titulo.create({
      data: {
        numero: "NF-1002",
        parcela: 1,
        clienteId: ids.beta,
        pedidoErp: "PL-3",
        valorCentavos: 50_000,
        emissao: day("2026-10-02"),
        vencimento: notDueYet,
        status: "EM_ABERTO",
        origem: "PLANILHA",
      },
    });
    await database.titulo.update({
      where: { numero_parcela: { numero: "NF-1002", parcela: 1 } },
      data: {
        origem: "ERP",
        pedidoErp: "PE-5",
        atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
      },
    });

    // Overdue receivables, relative to today. Issued in another week.
    const overdueDefaults = {
      pedidoErp: "PE-9",
      emissao: day("2026-10-15"),
      origem: "ERP" as const,
    };
    await database.titulo.createMany({
      data: [
        {
          ...overdueDefaults,
          numero: "AT-1",
          parcela: 1,
          clienteId: ids.alfa,
          valorCentavos: 10_000,
          vencimento: recifeDate(-30),
          status: "VENCIDO",
        },
        // Fell due yesterday, the ERP still says open: overdue anyway.
        {
          ...overdueDefaults,
          numero: "AT-1",
          parcela: 2,
          clienteId: ids.alfa,
          valorCentavos: 20_000,
          vencimento: recifeDate(-5),
          status: "EM_ABERTO",
        },
        {
          ...overdueDefaults,
          numero: "AT-2",
          parcela: 1,
          clienteId: ids.beta,
          valorCentavos: 40_000,
          vencimento: recifeDate(-1),
          status: "EM_ABERTO",
        },
        {
          ...overdueDefaults,
          numero: "AT-4",
          parcela: 1,
          clienteId: ids.delta,
          valorCentavos: 50_000,
          vencimento: recifeDate(-30),
          status: "VENCIDO",
        },
        // Not overdue: due today, paid, or from the spreadsheet.
        {
          ...overdueDefaults,
          numero: "AT-3",
          parcela: 1,
          clienteId: ids.casa,
          valorCentavos: 5_000,
          vencimento: recifeDate(0),
          status: "EM_ABERTO",
        },
        {
          ...overdueDefaults,
          numero: "AT-3",
          parcela: 2,
          clienteId: ids.casa,
          valorCentavos: 6_000,
          vencimento: recifeDate(-10),
          pagamento: recifeDate(-9),
          status: "PAGO",
        },
        {
          ...overdueDefaults,
          numero: "PL-AT3",
          parcela: 1,
          clienteId: ids.casa,
          valorCentavos: 7_000,
          vencimento: recifeDate(-60),
          status: "VENCIDO",
          origem: "PLANILHA",
        },
      ],
    });

    await database.registroSincronizacao.createMany({
      data: [
        {
          tipo: "SINCRONIZACAO_TITULOS",
          iniciouEm: new Date("2026-11-30T09:00:00Z"),
          terminouEm: new Date("2026-11-30T09:05:00Z"),
          resultado: "SUCESSO",
        },
        {
          tipo: "SINCRONIZACAO_TITULOS",
          iniciouEm: new Date("2026-11-30T10:00:00Z"),
          terminouEm: new Date("2026-11-30T10:05:00Z"),
          resultado: "PARCIAL",
        },
        {
          tipo: "SINCRONIZACAO_TITULOS",
          iniciouEm: new Date("2026-11-30T11:00:00Z"),
          terminouEm: new Date("2026-11-30T11:05:00Z"),
          resultado: "FALHA",
        },
        {
          tipo: "SINCRONIZACAO_CLIENTES",
          iniciouEm: new Date("2026-11-30T12:00:00Z"),
          terminouEm: new Date("2026-11-30T12:05:00Z"),
          resultado: "SUCESSO",
        },
      ],
    });

    const environment: Environment = {
      NODE_ENV: "test",
      SERVER_HOST: "0.0.0.0",
      SERVER_PORT: 3001,
      LOG_LEVEL: "silent",
      CORS_ORIGINS: "http://localhost:5173",
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: "a-test-secret-that-is-long-enough-for-hs256",
      ERP_API_URL: "https://erp.example.com",
      ERP_API_KEY: "erp-test-key",
      TRUST_PROXY: 0,
      corsOrigins: ["http://localhost:5173"],
    };
    app = createApp({
      database,
      environment,
      signInAttemptsPerMinute: 1000,
      erpClient: {} as ErpClient,
    });
  });

  afterAll(async () => {
    await database.$disconnect();
    await container.stop();
  });

  describe("access", () => {
    it.each(["patricia", "lucas"] as const)(
      "responds 403 to %s on both routes",
      async (user) => {
        const agent = await signInAs(user);

        await agent.get("/painel/semana").expect(403);
        await agent.get("/painel/clientes-em-atraso").expect(403);
      },
    );

    it("answers the finance role", async () => {
      const agent = await signInAs("sergio");

      await agent.get("/painel/semana").expect(200);
      await agent.get("/painel/clientes-em-atraso").expect(200);
    });
  });

  describe("GET /painel/semana", () => {
    it("counts orders known only from their ERP receivables, paid or not, once each, and no spreadsheet receivable", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/semana")
        .query({ data: "2026-10-01" })
        .expect(200);

      expect(response.body).toMatchObject({
        semana: { inicio: "2026-09-28", fim: "2026-10-04" },
        vendasCentavos: 300_000,
        semanaAnterior: {
          inicio: "2026-09-21",
          fim: "2026-09-27",
          vendasCentavos: 140_000,
        },
        variacaoPercentual: 114.3,
      });
    });

    it("splits the week by salesperson and by state, adding up to the total", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/semana")
        .query({ data: "2026-10-01" })
        .expect(200);

      expect(response.body.porVendedor).toEqual([
        {
          codigoVendedor: "Patrícia Lins",
          vendedorNome: "Patrícia Lins",
          vendasCentavos: 250_000,
        },
        // Deactivated salesperson: no name.
        {
          codigoVendedor: "Carlos Souza",
          vendedorNome: null,
          vendasCentavos: 30_000,
        },
        // The code belongs to a manager, not to a salesperson: no name.
        {
          codigoVendedor: "Renata Alves",
          vendedorNome: null,
          vendasCentavos: 20_000,
        },
      ]);
      expect(response.body.porUf).toEqual([
        { uf: "PE", vendasCentavos: 230_000 },
        { uf: "PB", vendasCentavos: 50_000 },
        { uf: "BA", vendasCentavos: 20_000 },
      ]);
    });

    it("has no variation when the previous week had no sales", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/semana")
        .query({ data: "2026-09-23" })
        .expect(200);

      expect(response.body).toMatchObject({
        semana: { inicio: "2026-09-21", fim: "2026-09-27" },
        vendasCentavos: 140_000,
        semanaAnterior: { vendasCentavos: 0 },
        variacaoPercentual: null,
      });
    });

    it("counts overdue clients by due date and shows the last complete receivables sync", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/semana")
        .query({ data: "2026-10-01" })
        .expect(200);

      expect(response.body.clientesEmAtraso).toEqual({
        quantidade: 3,
        vencidoCentavos: 120_000,
      });
      expect(response.body.ultimaSincronizacao).toEqual({
        titulosEm: "2026-11-30T10:05:00.000Z",
      });
    });
  });

  // Question 16 (2026-12-02): "sales" are the orders placed. Week of
  // 2026-11-04: Monday 2026-11-02 to Sunday 2026-11-08, with no other data.
  describe("weekly sales from each order source", () => {
    beforeAll(async () => {
      const produto = await database.produto.create({
        data: {
          codigoErp: "P9101",
          descricao: "Cabo flexível 2,5 mm² 100 m",
          categoria: "Cabos",
          unidade: "rolo",
          precoTabelaCentavos: 10_000,
          ativo: true,
          atualizadoNoErpEm: new Date("2026-11-01T10:00:00Z"),
        },
      });
      const historyLine = {
        clienteId: ids.alfa,
        produtoId: produto.id,
        vendedorNome: "Paty",
      };
      await database.pedidoHistorico.createMany({
        data: [
          // Spreadsheet order: one line counts, the cancelled one does not.
          {
            ...historyLine,
            numero: "41001",
            linha: 1,
            data: day("2026-11-03"),
            quantidade: 2,
            precoUnitarioCentavos: 10_000,
            cancelado: false,
          },
          {
            ...historyLine,
            numero: "41001",
            linha: 2,
            data: day("2026-11-03"),
            quantidade: 1,
            precoUnitarioCentavos: 5_000,
            cancelado: true,
          },
          // Every line cancelled: the order counts nothing.
          {
            ...historyLine,
            numero: "41002",
            linha: 1,
            data: day("2026-11-04"),
            quantidade: 9,
            precoUnitarioCentavos: 9_000,
            cancelado: true,
          },
        ],
      });

      const patricia = await database.usuario.findUniqueOrThrow({
        where: { email: users.patricia.email },
      });
      // Sent by the portal at 23:30 on Sunday 2026-11-08 in Recife, which is
      // already Monday 2026-11-09 in UTC.
      const sent = await database.pedido.create({
        data: {
          clienteId: ids.beta,
          vendedorId: patricia.id,
          status: "ENVIADO_AO_ERP",
          totalCentavos: 150_000,
          numeroErp: "70001",
          criadoEm: new Date("2026-11-05T12:00:00Z"),
        },
      });
      await database.historicoStatus.createMany({
        data: [
          {
            pedidoId: sent.id,
            de: "RASCUNHO",
            para: "ENVIANDO",
            usuarioId: patricia.id,
            em: new Date("2026-11-09T02:29:00Z"),
          },
          {
            pedidoId: sent.id,
            de: "ENVIANDO",
            para: "ENVIADO_AO_ERP",
            usuarioId: patricia.id,
            em: new Date("2026-11-09T02:30:00Z"),
          },
        ],
      });
      // Portal orders that never reached the ERP.
      for (const status of [
        "RASCUNHO",
        "BLOQUEADO_POR_CREDITO",
        "ERRO_DE_ENVIO",
      ] as const) {
        await database.pedido.create({
          data: {
            clienteId: ids.casa,
            vendedorId: patricia.id,
            status,
            totalCentavos: 77_700,
            criadoEm: new Date("2026-11-04T12:00:00Z"),
          },
        });
      }

      await database.titulo.createMany({
        data: [
          // Receivable of the spreadsheet order, billed the next week: the
          // order already counted from the spreadsheet.
          {
            numero: "VS-41001",
            parcela: 1,
            clienteId: ids.alfa,
            pedidoErp: "41001",
            valorCentavos: 20_000,
            emissao: day("2026-11-10"),
            vencimento: recifeDate(90),
            status: "EM_ABERTO",
            origem: "ERP",
          },
          // Receivable of the portal order: the order already counted.
          {
            numero: "VS-70001",
            parcela: 1,
            clienteId: ids.beta,
            pedidoErp: "70001",
            valorCentavos: 99_999,
            emissao: day("2026-11-05"),
            vencimento: recifeDate(90),
            status: "EM_ABERTO",
            origem: "ERP",
          },
          // Order placed directly in the ERP: known only from its two
          // receivables, on the earliest issue date.
          {
            numero: "VS-43800",
            parcela: 1,
            clienteId: ids.delta,
            pedidoErp: "43800",
            valorCentavos: 30_000,
            emissao: day("2026-11-04"),
            vencimento: recifeDate(90),
            status: "EM_ABERTO",
            origem: "ERP",
          },
          {
            numero: "VS-43800",
            parcela: 2,
            clienteId: ids.delta,
            pedidoErp: "43800",
            valorCentavos: 30_000,
            emissao: day("2026-11-20"),
            vencimento: recifeDate(90),
            status: "EM_ABERTO",
            origem: "ERP",
          },
        ],
      });
    });

    it("counts each order once, from the spreadsheet, the portal, or its receivables", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/semana")
        .query({ data: "2026-11-04" })
        .expect(200);

      expect(response.body).toMatchObject({
        semana: { inicio: "2026-11-02", fim: "2026-11-08" },
        vendasCentavos: 230_000,
      });
      expect(response.body.porVendedor).toEqual([
        {
          codigoVendedor: "Patrícia Lins",
          vendedorNome: "Patrícia Lins",
          vendasCentavos: 170_000,
        },
        {
          codigoVendedor: "Carlos Souza",
          vendedorNome: null,
          vendasCentavos: 60_000,
        },
      ]);
      expect(response.body.porUf).toEqual([
        { uf: "PB", vendasCentavos: 150_000 },
        { uf: "PE", vendasCentavos: 80_000 },
      ]);
    });

    it("does not count again the receivables of orders already counted", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/semana")
        .query({ data: "2026-11-10" })
        .expect(200);

      expect(response.body).toMatchObject({
        semana: { inicio: "2026-11-09", fim: "2026-11-15" },
        vendasCentavos: 0,
        semanaAnterior: { vendasCentavos: 230_000 },
        porVendedor: [],
        porUf: [],
      });
    });
  });

  // An order is its number, whatever client a receivable records it under.
  // Week of 2026-11-18: Monday 2026-11-16 to Sunday 2026-11-22.
  describe("weekly sales matched by order number", () => {
    beforeAll(async () => {
      const produto = await database.produto.create({
        data: {
          codigoErp: "P9102",
          descricao: "Eletroduto corrugado 25 mm 50 m",
          categoria: "Eletrodutos",
          unidade: "rolo",
          precoTabelaCentavos: 10_000,
          ativo: true,
          atualizadoNoErpEm: new Date("2026-11-01T10:00:00Z"),
        },
      });
      await database.pedidoHistorico.create({
        data: {
          clienteId: ids.alfa,
          produtoId: produto.id,
          vendedorNome: "Paty",
          numero: "41101",
          linha: 1,
          data: day("2026-11-17"),
          quantidade: 1,
          precoUnitarioCentavos: 10_000,
          cancelado: false,
        },
      });

      const patricia = await database.usuario.findUniqueOrThrow({
        where: { email: users.patricia.email },
      });
      const sent = await database.pedido.create({
        data: {
          clienteId: ids.beta,
          vendedorId: patricia.id,
          status: "ENVIADO_AO_ERP",
          totalCentavos: 50_000,
          numeroErp: "70101",
          criadoEm: new Date("2026-11-18T12:00:00Z"),
        },
      });
      await database.historicoStatus.create({
        data: {
          pedidoId: sent.id,
          de: "ENVIANDO",
          para: "ENVIADO_AO_ERP",
          usuarioId: patricia.id,
          em: new Date("2026-11-18T13:00:00Z"),
        },
      });
      // An ERP number with no send entry: the portal source cannot date it.
      await database.pedido.create({
        data: {
          clienteId: ids.beta,
          vendedorId: patricia.id,
          status: "ENVIADO_AO_ERP",
          totalCentavos: 99_000,
          numeroErp: "70102",
          criadoEm: new Date("2026-11-18T12:00:00Z"),
        },
      });

      const receivable = {
        parcela: 1,
        vencimento: recifeDate(90),
        status: "EM_ABERTO" as const,
        origem: "ERP" as const,
      };
      await database.titulo.createMany({
        data: [
          // Spreadsheet receivable whose order number is written differently
          // from the spreadsheet order: never a sale.
          {
            ...receivable,
            numero: "MN-PL",
            clienteId: ids.alfa,
            pedidoErp: "041101",
            valorCentavos: 10_000,
            emissao: day("2026-11-18"),
            origem: "PLANILHA",
          },
          // The spreadsheet order, billed under another client code.
          {
            ...receivable,
            numero: "MN-41101",
            clienteId: ids.casa,
            pedidoErp: "41101",
            valorCentavos: 10_000,
            emissao: day("2026-11-19"),
          },
          // The portal order, billed under another client code.
          {
            ...receivable,
            numero: "MN-70101",
            clienteId: ids.delta,
            pedidoErp: "70101",
            valorCentavos: 50_000,
            emissao: day("2026-11-19"),
          },
          // The order with no send entry, known from its receivable.
          {
            ...receivable,
            numero: "MN-70102",
            clienteId: ids.beta,
            pedidoErp: "70102",
            valorCentavos: 25_000,
            emissao: day("2026-11-20"),
          },
        ],
      });
    });

    it("counts each order once by its number, for the client of the source that counts it", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/semana")
        .query({ data: "2026-11-18" })
        .expect(200);

      expect(response.body).toMatchObject({
        semana: { inicio: "2026-11-16", fim: "2026-11-22" },
        vendasCentavos: 85_000,
      });
      // Casa and Delta (Carlos Souza) only have receivables of orders
      // already counted, so Carlos sells nothing this week.
      expect(response.body.porVendedor).toEqual([
        {
          codigoVendedor: "Patrícia Lins",
          vendedorNome: "Patrícia Lins",
          vendasCentavos: 85_000,
        },
      ]);
      expect(response.body.porUf).toEqual([
        { uf: "PB", vendasCentavos: 75_000 },
        { uf: "PE", vendasCentavos: 10_000 },
      ]);
    });
  });

  describe("GET /painel/clientes-em-atraso", () => {
    it("lists the largest delay first, then the largest amount", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/clientes-em-atraso")
        .expect(200);

      expect(response.body.itens).toEqual([
        {
          cliente: {
            id: ids.delta,
            codigoErp: "C9104",
            razaoSocial: "Delta Construções Ltda",
          },
          codigoVendedor: "Carlos Souza",
          vendedorNome: null,
          vencidoCentavos: 50_000,
          maiorAtrasoDias: 30,
        },
        {
          cliente: {
            id: ids.alfa,
            codigoErp: "C9101",
            razaoSocial: "Alfa Materiais Ltda",
          },
          codigoVendedor: "Patrícia Lins",
          vendedorNome: "Patrícia Lins",
          vencidoCentavos: 30_000,
          maiorAtrasoDias: 30,
        },
        {
          cliente: {
            id: ids.beta,
            codigoErp: "C9102",
            razaoSocial: "Beta Elétrica ME",
          },
          codigoVendedor: "Patrícia Lins",
          vendedorNome: "Patrícia Lins",
          vencidoCentavos: 40_000,
          maiorAtrasoDias: 1,
        },
      ]);
    });

    it("gives each client the same overdue amount and delay as the client profile rule", async () => {
      const agent = await signInAs("fernanda");
      const response = await agent
        .get("/painel/clientes-em-atraso")
        .expect(200);
      const receivables = await database.titulo.findMany({
        select: {
          clienteId: true,
          numero: true,
          parcela: true,
          valorCentavos: true,
          vencimento: true,
          status: true,
          origem: true,
        },
      });

      const expected = new Map<string, { total: number; days: number }>();
      for (const id of Object.values(ids)) {
        const overdue = listOverdueReceivables(
          receivables
            .filter((receivable) => receivable.clienteId === id)
            .map((receivable) => ({
              ...receivable,
              vencimento: receivable.vencimento.toISOString().slice(0, 10),
            })),
          recifeToday(),
        );
        if (overdue.length > 0) {
          expected.set(id, {
            total: overdue.reduce((sum, item) => sum + item.valorCentavos, 0),
            days: Math.max(...overdue.map((item) => item.diasEmAtraso)),
          });
        }
      }

      const actual = new Map(
        (
          response.body.itens as {
            cliente: { id: string };
            vencidoCentavos: number;
            maiorAtrasoDias: number;
          }[]
        ).map((item) => [
          item.cliente.id,
          { total: item.vencidoCentavos, days: item.maiorAtrasoDias },
        ]),
      );
      expect(actual).toEqual(expected);
    });

    it("lists only the clients of one salesperson", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/clientes-em-atraso")
        .query({ vendedor: "Carlos Souza" })
        .expect(200);

      expect(
        response.body.itens.map(
          (item: { cliente: { codigoErp: string } }) => item.cliente.codigoErp,
        ),
      ).toEqual(["C9104"]);
    });

    it("filters by the salesperson code an item of the list carries", async () => {
      const agent = await signInAs("fernanda");
      const all = await agent.get("/painel/clientes-em-atraso").expect(200);
      const delta = (
        all.body.itens as {
          cliente: { codigoErp: string };
          codigoVendedor: string;
        }[]
      ).find((item) => item.cliente.codigoErp === "C9104");

      const response = await agent
        .get("/painel/clientes-em-atraso")
        .query({ vendedor: delta?.codigoVendedor })
        .expect(200);

      expect(delta?.codigoVendedor).toBe("Carlos Souza");
      expect(
        response.body.itens.map(
          (item: { cliente: { codigoErp: string } }) => item.cliente.codigoErp,
        ),
      ).toEqual(["C9104"]);
    });

    it("answers an empty list for a salesperson without overdue clients", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/clientes-em-atraso")
        .query({ vendedor: "Renata Alves" })
        .expect(200);

      expect(response.body).toEqual({ itens: [] });
    });

    it("lists every overdue client when the salesperson filter is empty", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/painel/clientes-em-atraso")
        .query({ vendedor: "" })
        .expect(200);

      expect(response.body.itens).toHaveLength(3);
    });
  });

  // These run in order: first without any risk, then with risks recorded.
  describe("churn risk", () => {
    it("reports no risk before any was calculated", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent.get("/painel/semana").expect(200);

      expect(response.body.clientesEmRisco).toEqual({
        alto: 0,
        medio: 0,
        calculadoEm: null,
      });
    });

    // S3T05: the counts use the latest calculation (the largest calculadoEm)
    // and ATIVO clients only, the same rule as GET /clientes-em-risco.
    it("counts only the ATIVO clients of the latest calculation", async () => {
      const riskDefaults = {
        probabilidade: 0.5,
        motivoPrincipal: "Sem compras recentes",
        versaoModelo: "test",
      };
      await database.riscoChurn.createMany({
        data: [
          {
            ...riskDefaults,
            clienteId: ids.alfa,
            calculadoEm: new Date("2026-11-20T06:00:00Z"),
            faixa: "ALTO",
          },
          {
            ...riskDefaults,
            clienteId: ids.alfa,
            calculadoEm: new Date("2026-11-27T06:00:00Z"),
            faixa: "BAIXO",
          },
          {
            ...riskDefaults,
            clienteId: ids.beta,
            calculadoEm: new Date("2026-11-27T06:00:00Z"),
            faixa: "MEDIO",
          },
          // Left out of the latest calculation: its old ALTO no longer counts.
          {
            ...riskDefaults,
            clienteId: ids.casa,
            calculadoEm: new Date("2026-11-25T06:00:00Z"),
            faixa: "ALTO",
          },
          // Blocked by the ERP sync after the calculation.
          {
            ...riskDefaults,
            clienteId: ids.delta,
            calculadoEm: new Date("2026-11-27T06:00:00Z"),
            faixa: "ALTO",
          },
        ],
      });
      await database.cliente.update({
        where: { id: ids.delta },
        data: { status: "BLOQUEADO" },
      });
      const agent = await signInAs("fernanda");

      const response = await agent.get("/painel/semana").expect(200);

      expect(response.body.clientesEmRisco).toEqual({
        alto: 0,
        medio: 1,
        calculadoEm: "2026-11-27T06:00:00.000Z",
      });
    });

    // PM review of #31: with one parameter pair per client, more than about
    // 32 thousand clients pass PostgreSQL's limit of 65,535 parameters.
    it("counts the latest risk of 33,000 more clients", async () => {
      await database.$executeRaw`
        INSERT INTO "Cliente" (id, "codigoErp", "razaoSocial", cnpj, cidade, uf,
          segmento, "codigoVendedor", "limiteCreditoCentavos", status,
          "atualizadoNoErpEm", "atualizadoEm")
        SELECT gen_random_uuid(), 'S' || lpad(i::text, 6, '0'),
          'Cliente em escala ' || i, '8' || lpad(i::text, 13, '0'), 'Recife',
          'PE', 'Construtora', 'Carteira de escala', 100000,
          'ATIVO'::"StatusCliente", now(), now()
        FROM generate_series(1, 33000) AS i`;
      // An old ALTO for each of them, and a newer MEDIO or BAIXO.
      await database.$executeRaw`
        INSERT INTO "RiscoChurn" (id, "clienteId", "calculadoEm", probabilidade,
          faixa, "motivoPrincipal", "versaoModelo")
        SELECT gen_random_uuid(), c.id, ts.calculado, 0.5,
          (CASE
            WHEN ts.antigo THEN 'ALTO'
            WHEN substr(c."codigoErp", 2)::int % 2 = 0 THEN 'MEDIO'
            ELSE 'BAIXO'
          END)::"FaixaRisco",
          'Sem compras recentes', 'test'
        FROM "Cliente" c
        CROSS JOIN (VALUES
          (timestamptz '2026-11-01T06:00:00Z', true),
          (timestamptz '2026-11-28T06:00:00Z', false)
        ) AS ts(calculado, antigo)
        WHERE c."codigoErp" LIKE 'S%'`;
      const agent = await signInAs("fernanda");

      const response = await agent.get("/painel/semana").expect(200);

      // Only the new clients are in the latest calculation: 16,500 are MEDIO
      // and their old ALTO no longer counts.
      expect(response.body.clientesEmRisco).toEqual({
        alto: 0,
        medio: 16_500,
        calculadoEm: "2026-11-28T06:00:00.000Z",
      });
    });
  });
});
