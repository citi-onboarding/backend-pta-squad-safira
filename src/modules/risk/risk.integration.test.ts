import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VERSAO_MODELO_SEED } from "../../shared/churn/model-version.js";
import { parseEnvironment } from "../../shared/config/env.js";
import type { Database } from "../../shared/database/create-database.js";
import type { Papel } from "../../shared/database/generated/enums.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { hashPassword } from "../../shared/security/password.js";
import {
  churnRiskContactProblemSchema,
  churnRiskListItemSchema,
  churnRiskListSchema,
} from "./risk.schemas.js";

let container: StartedTestContainer;
let database: Database;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const password = "integration-password";
const users = {
  fernanda: {
    nome: "Fernanda Cavalcanti",
    email: "fernanda@distrilux.com.br",
    papel: "GERENTE",
    codigoVendedor: null,
  },
  sergio: {
    nome: "Sérgio Barros",
    email: "sergio@distrilux.com.br",
    papel: "FINANCEIRO",
    codigoVendedor: null,
  },
  patricia: {
    nome: "Patrícia",
    email: "patricia@distrilux.com.br",
    papel: "VENDEDOR",
    codigoVendedor: "Patrícia Lins",
  },
  lucas: {
    nome: "Lucas Moura",
    email: "lucas@distrilux.com.br",
    papel: "ADMINISTRADOR",
    codigoVendedor: null,
  },
} satisfies Record<
  string,
  { nome: string; email: string; papel: Papel; codigoVendedor: string | null }
>;

// Four weekly calculations; the last one is the latest.
const week0 = new Date("2026-11-09T09:00:00Z");
const week1 = new Date("2026-11-16T09:00:00Z");
const week2 = new Date("2026-11-23T09:00:00Z");
const latest = new Date("2026-11-30T09:00:00Z");
// The development seed's calculation, a week before the real ones.
const seedCalculation = new Date("2026-11-02T03:00:00Z");

// Dates relative to today in Recife, so the revenue window does not depend
// on when the test runs.
function recifeDate(offsetInDays: number): Date {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Recife",
  }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetInDays);
  return date;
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
  uf: "PE",
  segmento: "Construtora",
  status: "ATIVO" as "ATIVO" | "BLOQUEADO",
  codigoVendedor: "Patrícia Lins",
  limiteCreditoCentavos: 1_000_000,
  atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
};

const receivableDefaults = {
  pedidoErp: "PE-1",
  vencimento: recifeDate(30),
  status: "EM_ABERTO" as const,
  origem: "ERP" as const,
};

const riskDefaults = {
  probabilidade: 0.5,
  motivoPrincipal: "Sem compras recentes.",
  versaoModelo: "test",
};

const ids = {
  alfa: "",
  beta: "",
  casa: "",
  delta: "",
  eco: "",
  foco: "",
  gama: "",
  icone: "",
};
const risks = {
  alfaWeek0: "",
  alfaWeek2: "",
  alfaLatest: "",
  casaLatest: "",
  deltaLatest: "",
  ecoWeek2: "",
  focoLatest: "",
  betaLatest: "",
};
const contactBody = {
  resultado: "PROBLEMA_COM_A_DISTRILUX",
  proximaAcao: "Levar a reclamação da entrega à gerente e retornar na sexta.",
} as const;

async function createClient(
  codigoErp: string,
  razaoSocial: string,
  cnpj: string,
  overrides: Partial<typeof clientDefaults> = {},
): Promise<string> {
  const client = await database.cliente.create({
    data: { ...clientDefaults, codigoErp, razaoSocial, cnpj, ...overrides },
  });
  return client.id;
}

async function createRisk(
  clienteId: string,
  calculadoEm: Date,
  faixa: "ALTO" | "MEDIO" | "BAIXO",
  overrides: Partial<typeof riskDefaults> & {
    contatoRegistradoEm?: Date;
    contatoRegistradoPorId?: string;
  } = {},
): Promise<string> {
  const risk = await database.riscoChurn.create({
    data: { ...riskDefaults, clienteId, calculadoEm, faixa, ...overrides },
  });
  return risk.id;
}

describe("churn-risk list with PostgreSQL", () => {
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
      data: [
        { senhaHash, ...users.fernanda },
        { senhaHash, ...users.sergio },
        { senhaHash, ...users.patricia },
        { senhaHash, ...users.lucas },
      ],
    });
    const fernanda = await database.usuario.findUniqueOrThrow({
      where: { email: users.fernanda.email },
    });

    // ALTO for three weeks in a row after a MEDIO: the run started on week 1.
    // The only contact is on week 0, before the run.
    ids.alfa = await createClient(
      "C9101",
      "Alfa Construções Ltda",
      "10000000000101",
    );
    risks.alfaWeek0 = await createRisk(ids.alfa, week0, "MEDIO", {
      contatoRegistradoEm: new Date("2026-11-10T14:00:00Z"),
      contatoRegistradoPorId: fernanda.id,
    });
    await createRisk(ids.alfa, week1, "ALTO");
    risks.alfaWeek2 = await createRisk(ids.alfa, week2, "ALTO");
    risks.alfaLatest = await createRisk(ids.alfa, latest, "ALTO", {
      probabilidade: 0.6,
      motivoPrincipal: "Está há 75 dias sem comprar.",
    });
    await database.titulo.createMany({
      data: [
        // The first day of the window counts; the day before does not.
        {
          ...receivableDefaults,
          numero: "NF-9101",
          parcela: 1,
          clienteId: ids.alfa,
          valorCentavos: 100_000,
          emissao: recifeDate(-365),
        },
        {
          ...receivableDefaults,
          numero: "NF-9102",
          parcela: 1,
          clienteId: ids.alfa,
          valorCentavos: 1_000_000,
          emissao: recifeDate(-366),
        },
        // Today counts, paid or not, from either origin.
        {
          ...receivableDefaults,
          numero: "NF-9103",
          parcela: 1,
          clienteId: ids.alfa,
          valorCentavos: 20_000,
          emissao: recifeDate(0),
          pagamento: recifeDate(0),
          status: "PAGO",
        },
        {
          ...receivableDefaults,
          numero: "PL-9104",
          parcela: 1,
          clienteId: ids.alfa,
          valorCentavos: 3_000,
          emissao: recifeDate(-100),
          origem: "PLANILHA",
        },
      ],
    });

    // MEDIO, another salesperson without a portal user, no receivables.
    ids.beta = await createClient(
      "C9102",
      "Beta Revenda ME",
      "10000000000102",
      {
        codigoVendedor: "Juliana Freitas",
        segmento: "Revenda",
      },
    );
    // High on week 2, medium now: the profile shows the newer MEDIO.
    await createRisk(ids.beta, week2, "ALTO");
    risks.betaLatest = await createRisk(ids.beta, latest, "MEDIO", {
      probabilidade: 0.7,
      motivoPrincipal: "Comprou 40% menos nos últimos 3 meses.",
    });
    // An order sent to the ERP with no receivable yet changes neither the
    // revenue nor the last purchase.
    const patricia = await database.usuario.findUniqueOrThrow({
      where: { email: users.patricia.email },
    });
    await database.pedido.create({
      data: {
        clienteId: ids.beta,
        vendedorId: patricia.id,
        status: "ENVIADO_AO_ERP",
        totalCentavos: 900_000,
        numeroErp: "PE-9102",
      },
    });

    // Blocked after the calculation.
    ids.casa = await createClient(
      "C9103",
      "Casa Bloqueada Ltda",
      "10000000000103",
      { status: "BLOQUEADO" },
    );
    risks.casaLatest = await createRisk(ids.casa, latest, "ALTO");

    // High on week 2, BAIXO in the latest calculation.
    ids.delta = await createClient(
      "C9104",
      "Delta Baixo Ltda",
      "10000000000104",
    );
    await createRisk(ids.delta, week2, "ALTO");
    risks.deltaLatest = await createRisk(ids.delta, latest, "BAIXO", {
      motivoPrincipal: "Compra com regularidade.",
    });

    // Left out of the latest calculation: its newest risk is from week 2.
    ids.eco = await createClient("C9105", "Eco Antigo Ltda", "10000000000105");
    risks.ecoWeek2 = await createRisk(ids.eco, week2, "ALTO");

    // ALTO on week 0, left out of week 1 (blocked for a while), and ALTO
    // again since week 2: the gap ends the first run, so the run starts on
    // week 2.
    ids.foco = await createClient(
      "C9106",
      "Foco Elétrica Ltda",
      "10000000000106",
    );
    await createRisk(ids.foco, week0, "ALTO");
    await createRisk(ids.foco, week2, "ALTO");
    risks.focoLatest = await createRisk(ids.foco, latest, "ALTO", {
      probabilidade: 0.9,
    });

    // ALTO in the seed calculation and in every real one since: the seed row
    // does not count once real calculations exist, so the run starts on
    // week 0.
    ids.icone = await createClient(
      "C9108",
      "Ícone Instalações Ltda",
      "10000000000108",
      { codigoVendedor: "Juliana Freitas" },
    );
    await createRisk(ids.icone, seedCalculation, "ALTO", {
      versaoModelo: VERSAO_MODELO_SEED,
    });
    for (const calculadoEm of [week0, week1, week2]) {
      await createRisk(ids.icone, calculadoEm, "ALTO");
    }
    await createRisk(ids.icone, latest, "ALTO", { probabilidade: 0.55 });

    // Never scored.
    ids.gama = await createClient("C9107", "Gama Nova Ltda", "10000000000107");

    const environment = parseEnvironment({
      NODE_ENV: "test",
      SERVER_HOST: "0.0.0.0",
      SERVER_PORT: "3001",
      LOG_LEVEL: "silent",
      CORS_ORIGINS: "http://localhost:5173",
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: "a-test-secret-that-is-long-enough-for-hs256",
      ERP_API_URL: "https://erp.example.com",
      ERP_API_KEY: "erp-test-key",
      TRUST_PROXY: "0",
    });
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

  describe("GET /clientes-em-risco", () => {
    it("lists the ATIVO clients of the latest calculation in the ALTO and MEDIO bands, in order", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent.get("/clientes-em-risco").expect(200);
      const list = churnRiskListSchema.parse(response.body);

      expect(list.calculadoEm).toBe("2026-11-30T09:00:00.000Z");
      expect(list.itens.map((item) => item.cliente.codigoErp)).toEqual([
        "C9106",
        "C9101",
        "C9108",
        "C9102",
      ]);
      expect(list.segmentos).toEqual(["Construtora", "Revenda"]);
      expect(list.vendedores).toEqual([
        { codigoVendedor: "Juliana Freitas", nome: null },
        { codigoVendedor: "Patrícia Lins", nome: "Patrícia" },
      ]);
    });

    it("computes revenue on the 365-day edges, the last purchase as in the profile, and the contact deadline from the start of the run", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent.get("/clientes-em-risco").expect(200);
      const list = churnRiskListSchema.parse(response.body);
      const alfa = list.itens.find((item) => item.cliente.id === ids.alfa);
      const beta = list.itens.find((item) => item.cliente.id === ids.beta);

      expect(alfa).toEqual({
        riscoId: risks.alfaLatest,
        cliente: {
          id: ids.alfa,
          codigoErp: "C9101",
          razaoSocial: "Alfa Construções Ltda",
          segmento: "Construtora",
        },
        codigoVendedor: "Patrícia Lins",
        vendedorNome: "Patrícia",
        faixa: "ALTO",
        motivoPrincipal: "Está há 75 dias sem comprar.",
        calculadoEm: "2026-11-30T09:00:00.000Z",
        ultimaCompraEm: recifeDate(0).toISOString().slice(0, 10),
        faturamento12MesesCentavos: 123_000,
        // The most recent contact, from an earlier calculation.
        // Recorded before question 20 was answered: no outcome yet.
        contato: {
          em: "2026-11-10T14:00:00.000Z",
          porNome: "Fernanda Cavalcanti",
          resultado: null,
          proximaAcao: null,
        },
        // Monday 16/11 plus 2 business days; that contact was before the run.
        prazoContato: "2026-11-18",
        contatoAtrasado: true,
      });
      // The same day as the profile's last order.
      const profile = await agent.get(`/clientes/${ids.alfa}`).expect(200);
      expect(profile.body.ultimoPedidoEm.slice(0, 10)).toBe(
        alfa?.ultimaCompraEm,
      );
      expect(beta).toMatchObject({
        vendedorNome: null,
        ultimaCompraEm: null,
        faturamento12MesesCentavos: 0,
        contato: null,
        prazoContato: null,
        contatoAtrasado: false,
      });
    });

    it("ends the ALTO run at a week without a row and ignores the seed rows once real calculations exist", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent.get("/clientes-em-risco").expect(200);
      const list = churnRiskListSchema.parse(response.body);
      const foco = list.itens.find((item) => item.cliente.id === ids.foco);
      const icone = list.itens.find((item) => item.cliente.id === ids.icone);

      // The week without a row ended foco's first run: it starts on week 2.
      expect(foco).toMatchObject({
        prazoContato: "2026-11-25",
        contatoAtrasado: true,
      });
      // The seed row does not count: the run starts on week 0.
      expect(icone?.prazoContato).toBe("2026-11-11");
    });

    it("lists every portfolio for finance, the same as for the sales manager", async () => {
      const finance = await signInAs("sergio");
      const manager = await signInAs("fernanda");

      const forFinance = await finance.get("/clientes-em-risco").expect(200);
      const forManager = await manager.get("/clientes-em-risco").expect(200);

      expect(forFinance.body).toEqual(forManager.body);
      expect(forFinance.body.itens).toHaveLength(4);
    });

    it("filters by segment and keeps the filter choices", async () => {
      const agent = await signInAs("sergio");

      const response = await agent
        .get("/clientes-em-risco")
        .query({ segmento: "Revenda", vendedor: "" })
        .expect(200);
      const list = churnRiskListSchema.parse(response.body);

      expect(list.itens.map((item) => item.cliente.id)).toEqual([ids.beta]);
      expect(list.segmentos).toEqual(["Construtora", "Revenda"]);
      expect(list.vendedores).toHaveLength(2);
    });

    it("filters by a URL-encoded salesperson name", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent
        .get("/clientes-em-risco?vendedor=Patr%C3%ADcia%20Lins")
        .expect(200);

      expect(
        churnRiskListSchema
          .parse(response.body)
          .itens.map((item) => item.cliente.id),
      ).toEqual([ids.foco, ids.alfa]);
    });

    it("lists only the salesperson's portfolio and refuses the salesperson filter", async () => {
      const agent = await signInAs("patricia");

      const response = await agent.get("/clientes-em-risco").expect(200);
      const list = churnRiskListSchema.parse(response.body);

      expect(list.itens.map((item) => item.cliente.id)).toEqual([
        ids.foco,
        ids.alfa,
      ]);
      expect(list.vendedores).toEqual([
        { codigoVendedor: "Patrícia Lins", nome: "Patrícia" },
      ]);
      expect(list.segmentos).toEqual(["Construtora"]);
      await agent
        .get("/clientes-em-risco")
        .query({ vendedor: "Juliana Freitas" })
        .expect(403);
    });

    it("refuses the administrator", async () => {
      const agent = await signInAs("lucas");

      await agent.get("/clientes-em-risco").expect(403);
    });

    it("shows the same numbers on the dashboard", async () => {
      const agent = await signInAs("fernanda");

      const dashboard = await agent.get("/painel/semana").expect(200);

      expect(dashboard.body.clientesEmRisco).toEqual({
        alto: 3,
        medio: 1,
        calculadoEm: "2026-11-30T09:00:00.000Z",
      });
    });
  });

  describe("GET /clientes/:id risk", () => {
    it.each([
      [
        "alfa",
        {
          faixa: "ALTO",
          motivoPrincipal: "Está há 75 dias sem comprar.",
          calculadoEm: "2026-11-30T09:00:00.000Z",
        },
      ],
      [
        "delta",
        {
          faixa: "BAIXO",
          motivoPrincipal: "Compra com regularidade.",
          calculadoEm: "2026-11-30T09:00:00.000Z",
        },
      ],
      // The newer MEDIO wins over the older ALTO.
      [
        "beta",
        {
          faixa: "MEDIO",
          motivoPrincipal: "Comprou 40% menos nos últimos 3 meses.",
          calculadoEm: "2026-11-30T09:00:00.000Z",
        },
      ],
      // Outside the latest calculation, the profile still shows its newest risk.
      [
        "eco",
        {
          faixa: "ALTO",
          motivoPrincipal: "Sem compras recentes.",
          calculadoEm: "2026-11-23T09:00:00.000Z",
        },
      ],
      ["gama", null],
    ] as const)("shows the newest risk of %s", async (client, risco) => {
      const agent = await signInAs("fernanda");

      const response = await agent.get(`/clientes/${ids[client]}`).expect(200);

      expect(response.body.risco).toEqual(risco);
    });
  });

  // These run in order: they record contacts.
  describe("POST /clientes-em-risco/:riscoId/contato", () => {
    it("refuses the finance role", async () => {
      const agent = await signInAs("sergio");

      await agent
        .post(`/clientes-em-risco/${risks.focoLatest}/contato`)
        .send(contactBody)
        .expect(403);
    });

    it("answers 404 to a salesperson for another portfolio's client", async () => {
      const agent = await signInAs("patricia");

      await agent
        .post(`/clientes-em-risco/${risks.betaLatest}/contato`)
        .send(contactBody)
        .expect(404);
      const row = await database.riscoChurn.findUniqueOrThrow({
        where: { id: risks.betaLatest },
      });
      expect(row.contatoRegistradoEm).toBeNull();
    });

    it("answers 404 for an unknown risk", async () => {
      const agent = await signInAs("fernanda");

      await agent
        .post("/clientes-em-risco/6a1f3c2e-8b7d-4e5f-9a0b-1c2d3e4f5a6b/contato")
        .send(contactBody)
        .expect(404);
    });

    it.each([
      ["an earlier calculation of the client", "alfaWeek2"],
      ["a client left out of the latest calculation", "ecoWeek2"],
      ["a BAIXO risk", "deltaLatest"],
      ["a client that is no longer ATIVO", "casaLatest"],
    ] as const)(
      "answers RISCO_DESATUALIZADO for %s and records nothing",
      async (_case, risk) => {
        const agent = await signInAs("fernanda");

        const response = await agent
          .post(`/clientes-em-risco/${risks[risk]}/contato`)
          .send(contactBody)
          .expect(409);

        expect(churnRiskContactProblemSchema.parse(response.body).codigo).toBe(
          "RISCO_DESATUALIZADO",
        );
        const row = await database.riscoChurn.findUniqueOrThrow({
          where: { id: risks[risk] },
        });
        expect(row.contatoRegistradoEm).toBeNull();
      },
    );

    it("writes nothing when the risk stopped being a list item after it was read", async () => {
      const { PrismaChurnRiskRepository } =
        await import("./risk.repository.js");
      const repository = new PrismaChurnRiskRepository(database);
      const fernanda = await database.usuario.findUniqueOrThrow({
        where: { email: users.fernanda.email },
      });

      // The service read these risks as current; the write checks again.
      const writes = await Promise.all(
        [
          risks.casaLatest,
          risks.deltaLatest,
          risks.alfaWeek2,
          risks.ecoWeek2,
        ].map((id) =>
          repository.recordContact(
            id,
            fernanda.id,
            new Date(),
            latest,
            contactBody,
          ),
        ),
      );

      expect(writes).toEqual([false, false, false, false]);
      await expect(
        database.riscoChurn.count({
          where: {
            id: {
              in: [
                risks.casaLatest,
                risks.deltaLatest,
                risks.alfaWeek2,
                risks.ecoWeek2,
              ],
            },
            contatoRegistradoEm: { not: null },
          },
        }),
      ).resolves.toBe(0);
    });

    it("records the salesperson's contact with its outcome and next action", async () => {
      const agent = await signInAs("patricia");
      const before = Date.now();

      const response = await agent
        .post(`/clientes-em-risco/${risks.focoLatest}/contato`)
        .send(contactBody)
        .expect(200);
      const item = churnRiskListItemSchema.parse(response.body);

      expect(item.riscoId).toBe(risks.focoLatest);
      expect(item.contato).toMatchObject({
        porNome: users.patricia.nome,
        ...contactBody,
      });
      expect(Date.parse(item.contato?.em ?? "")).toBeGreaterThanOrEqual(
        before - 1000,
      );
      expect(item.contatoAtrasado).toBe(false);
      const row = await database.riscoChurn.findUniqueOrThrow({
        where: { id: risks.focoLatest },
        include: { contatoRegistradoPor: true },
      });
      expect(row).toMatchObject({
        contatoResultado: contactBody.resultado,
        contatoProximaAcao: contactBody.proximaAcao,
      });
      expect(row.contatoRegistradoPor?.email).toBe(users.patricia.email);
    });

    it("keeps the first contact and answers CONTATO_JA_REGISTRADO", async () => {
      const agent = await signInAs("fernanda");
      const first = await database.riscoChurn.findUniqueOrThrow({
        where: { id: risks.focoLatest },
      });

      const response = await agent
        .post(`/clientes-em-risco/${risks.focoLatest}/contato`)
        .send(contactBody)
        .expect(409);

      expect(churnRiskContactProblemSchema.parse(response.body).codigo).toBe(
        "CONTATO_JA_REGISTRADO",
      );
      const row = await database.riscoChurn.findUniqueOrThrow({
        where: { id: risks.focoLatest },
      });
      expect(row.contatoRegistradoEm).toEqual(first.contatoRegistradoEm);
    });

    it("records one contact when two clicks arrive together", async () => {
      const agent = await signInAs("fernanda");
      const path = `/clientes-em-risco/${risks.alfaLatest}/contato`;

      const responses = await Promise.all([
        agent.post(path).send(contactBody),
        agent.post(path).send(contactBody),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 409,
      ]);
      const conflict = responses.find((response) => response.status === 409);
      expect(conflict?.body.codigo).toBe("CONTATO_JA_REGISTRADO");
    });

    it("shows the new contact in the list, so the client is no longer late", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent.get("/clientes-em-risco").expect(200);
      const alfa = churnRiskListSchema
        .parse(response.body)
        .itens.find((item) => item.cliente.id === ids.alfa);

      expect(alfa?.contato?.porNome).toBe("Fernanda Cavalcanti");
      expect(alfa?.contato?.em).not.toBe("2026-11-10T14:00:00.000Z");
      expect(alfa?.contatoAtrasado).toBe(false);
    });
  });
});
