import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { parseEnvironment } from "../../shared/config/env.js";
import { addDays, businessDate } from "../../shared/credit/business-date.js";
import { toUtcDate } from "../../shared/credit/business-date.js";
import type { Database } from "../../shared/database/create-database.js";
import type { Papel } from "../../shared/database/generated/enums.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { hashPassword } from "../../shared/security/password.js";
import type { PrismaAuthRepository } from "../auth/auth.repository.js";
import { PrismaTriageRepository } from "../triage/triage.repository.js";

let container: StartedTestContainer;
let database: Database;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;
let authRepositoryAt: (instant: string) => PrismaAuthRepository;

const password = "integration-password";
const users = {
  patricia: { nome: "Patrícia", codigoVendedor: "Patrícia Lins" },
  juliana: { nome: "Juliana", codigoVendedor: "Juliana Freitas" },
  ricardo: { nome: "Ricardo", codigoVendedor: "Ricardo Souza" },
  gerente: { nome: "Fernanda", papel: "GERENTE" },
  financeiro: { nome: "Sérgio", papel: "FINANCEIRO" },
  admin: { nome: "Lucas", papel: "ADMINISTRADOR" },
} satisfies Record<
  string,
  { nome: string; papel?: Papel; codigoVendedor?: string }
>;
type UserKey = keyof typeof users;

const ids = {} as Record<UserKey, string>;
const clients = {} as Record<"patricia" | "juliana" | "ricardo", string>;
const risks = {} as Record<"patricia" | "juliana" | "ricardo", string>;

const email = (user: UserKey) => `${user}@distrilux.test`;

function today(offset = 0): string {
  return addDays(businessDate(new Date()), offset);
}

async function signInAs(user: UserKey) {
  const agent = request.agent(app);
  await agent
    .post("/auth/login")
    .send({ email: email(user), senha: password })
    .expect(200);
  return agent;
}

type Agent = Awaited<ReturnType<typeof signInAs>>;

function insert(
  vendedor: UserKey,
  substituto: UserKey,
  inicio: string,
  fim: string,
) {
  return database.substituicao.create({
    data: {
      vendedorId: ids[vendedor],
      substitutoId: ids[substituto],
      criadoPorId: ids.gerente,
      inicio: toUtcDate(inicio),
      fim: toUtcDate(fim),
    },
  });
}

function create(agent: Agent, inicio: string, fim: string) {
  return agent.post("/substituicoes").send({
    vendedorId: ids.patricia,
    substitutoId: ids.juliana,
    inicio,
    fim,
  });
}

async function listedClients(agent: Agent): Promise<string[]> {
  const response = await agent.get("/clientes").expect(200);
  return (response.body.itens as { codigoErp: string }[])
    .map(({ codigoErp }) => codigoErp)
    .sort();
}

async function riskClients(agent: Agent): Promise<string[]> {
  const response = await agent.get("/clientes-em-risco").expect(200);
  return (response.body.itens as { cliente: { codigoErp: string } }[])
    .map(({ cliente }) => cliente.codigoErp)
    .sort();
}

async function orderClients(agent: Agent): Promise<string[]> {
  const response = await agent.get("/pedidos").expect(200);
  return (response.body.itens as { cliente: { codigoErp: string } }[])
    .map(({ cliente }) => cliente.codigoErp)
    .sort();
}

describe("vacation substitutions with PostgreSQL", () => {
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
    const { PrismaAuthRepository } = await import("../auth/auth.repository.js");
    database = createDatabase(databaseUrl);
    authRepositoryAt = (instant) =>
      new PrismaAuthRepository(database, () => new Date(instant));

    const senhaHash = await hashPassword(password);
    for (const [key, user] of Object.entries(users)) {
      const created = await database.usuario.create({
        data: {
          papel: "VENDEDOR",
          ...user,
          email: email(key as UserKey),
          senhaHash,
        },
      });
      ids[key as UserKey] = created.id;
    }

    const owners = [
      ["patricia", "C9001", "11222333000181"],
      ["juliana", "C9003", "77888999000181"],
      ["ricardo", "C9007", "22333444000181"],
    ] as const;
    for (const [owner, codigoErp, cnpj] of owners) {
      const client = await database.cliente.create({
        data: {
          codigoErp,
          cnpj,
          razaoSocial: `Cliente ${codigoErp} Ltda`,
          cidade: "Recife",
          uf: "PE",
          segmento: "Construtora",
          status: "ATIVO",
          codigoVendedor: users[owner].codigoVendedor,
          limiteCreditoCentavos: 1_000_000,
          atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
        },
      });
      clients[owner] = client.id;
      const risk = await database.riscoChurn.create({
        data: {
          clienteId: client.id,
          calculadoEm: new Date("2026-12-07T09:00:00Z"),
          probabilidade: 0.8,
          faixa: "ALTO",
          motivoPrincipal: "Sem compras recentes.",
          versaoModelo: "integration",
        },
      });
      risks[owner] = risk.id;
    }

    const environment = parseEnvironment({
      NODE_ENV: "test",
      SERVER_HOST: "0.0.0.0",
      SERVER_PORT: "3001",
      LOG_LEVEL: "silent",
      CORS_ORIGINS: "http://localhost:5173",
      DATABASE_URL: databaseUrl,
      ERP_API_URL: "https://erp.example.com",
      ERP_API_KEY: "erp-test-key",
      SESSION_SECRET: "a-test-secret-that-is-long-enough-for-hs256",
      TRUST_PROXY: "0",
    });
    app = createApp({
      database,
      environment,
      erpClient: {} as ErpClient,
      signInAttemptsPerMinute: 1_000,
    });
  });

  afterAll(async () => {
    await database.$disconnect();
    await container.stop();
  });

  beforeEach(async () => {
    await database.substituicao.deleteMany();
  });

  it("creates the table with the indexes of the migration", async () => {
    const indexes = await database.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'Substituicao'`;
    const definitions = indexes.map(({ indexdef }) => indexdef).join("\n");

    expect(definitions).toContain('("vendedorId", inicio, fim)');
    expect(definitions).toContain('("substitutoId", inicio, fim)');
  });

  describe("portfolio of the session", () => {
    const own = "Juliana Freitas";
    const both = [own, "Patrícia Lins"];

    async function codesAt(instant: string, user: UserKey = "juliana") {
      const session = await authRepositoryAt(instant).findSessionUser(
        ids[user],
      );
      return session?.codigosVendedor;
    }

    // Recife is UTC-3: a day starts at 03:00 UTC.
    it.each([
      ["the day before the first", "2027-01-04T02:59:59Z", [own]],
      ["the start of the first day", "2027-01-04T03:00:00Z", both],
      ["the end of the last day", "2027-01-16T02:59:59Z", both],
      ["the day after the last", "2027-01-16T03:00:00Z", [own]],
    ])("answers at %s", async (_case, instant, codes) => {
      await insert("patricia", "juliana", "2027-01-04", "2027-01-15");

      await expect(codesAt(instant)).resolves.toEqual(codes);
    });

    const during = "2027-01-10T12:00:00Z";

    it("ignores an ended substitution", async () => {
      const row = await insert(
        "patricia",
        "juliana",
        "2027-01-04",
        "2027-01-15",
      );
      await database.substituicao.update({
        where: { id: row.id },
        data: { encerradaEm: new Date("2027-01-05T12:00:00Z") },
      });

      await expect(codesAt(during)).resolves.toEqual([own]);
    });

    it("keeps the covered salesperson's own portfolio", async () => {
      await insert("patricia", "juliana", "2027-01-04", "2027-01-15");

      await expect(codesAt(during, "patricia")).resolves.toEqual([
        "Patrícia Lins",
      ]);
    });

    it("does not pass the coverage on", async () => {
      await insert("patricia", "juliana", "2027-01-04", "2027-01-15");
      await insert("ricardo", "patricia", "2027-01-04", "2027-01-15");

      await expect(codesAt(during)).resolves.toEqual(both);
    });

    it.each([
      ["inactive", { ativo: false }],
      ["no longer a salesperson", { papel: "GERENTE" as const }],
      [
        "no longer a salesperson and without a code",
        { papel: "GERENTE" as const, codigoVendedor: null },
      ],
    ])("ignores a covered salesperson who is %s", async (_case, change) => {
      await insert("patricia", "juliana", "2027-01-04", "2027-01-15");
      const where = { id: ids.patricia };
      await database.usuario.update({ where, data: change });
      try {
        await expect(codesAt(during)).resolves.toEqual([own]);
      } finally {
        await database.usuario.update({
          where,
          data: {
            ativo: true,
            papel: "VENDEDOR",
            codigoVendedor: users.patricia.codigoVendedor,
          },
        });
      }
    });
  });

  it("lets the order review of the triage read a covered client", async () => {
    const triage = new PrismaTriageRepository(database);
    const where = { id: clients.patricia };
    const viewer = (codigosVendedor: string[]) => ({
      papel: "VENDEDOR" as const,
      codigosVendedor,
    });

    await expect(
      triage.findReviewCustomer(where, viewer(["Juliana Freitas"])),
    ).resolves.toBeNull();
    await expect(
      triage.findReviewCustomer(
        where,
        viewer(["Juliana Freitas", "Patrícia Lins"]),
      ),
    ).resolves.toMatchObject({ id: clients.patricia });
  });

  it("opens and closes the access of the substitute", async () => {
    const manager = await signInAs("gerente");
    const substitute = await signInAs("juliana");
    const covered = await signInAs("patricia");

    await expect(listedClients(substitute)).resolves.toEqual(["C9003"]);
    await substitute.get(`/clientes/${clients.patricia}`).expect(404);

    const created = await create(manager, today(), today(5)).expect(201);
    expect(created.body.situacao).toBe("EM_VIGOR");

    const me = await substitute.get("/auth/me").expect(200);
    expect(me.body.substituicoesEmVigor).toEqual([
      {
        id: created.body.id,
        vendedorNome: "Patrícia",
        codigoVendedor: "Patrícia Lins",
        fim: today(5),
      },
    ]);
    for (const other of [covered, manager]) {
      const response = await other.get("/auth/me").expect(200);
      expect(response.body.substituicoesEmVigor).toEqual([]);
    }

    await expect(listedClients(substitute)).resolves.toEqual([
      "C9001",
      "C9003",
    ]);
    await expect(listedClients(covered)).resolves.toEqual(["C9001"]);
    await substitute.get(`/clientes/${clients.patricia}`).expect(200);
    await substitute.get(`/clientes/${clients.ricardo}`).expect(404);
    await expect(riskClients(substitute)).resolves.toEqual(["C9001", "C9003"]);

    const draft = await substitute
      .post("/pedidos")
      .send({ clienteId: clients.patricia })
      .expect(201);
    expect(draft.body).toMatchObject({
      criadoPor: { id: ids.juliana },
      vendedor: { codigoVendedor: "Patrícia Lins" },
    });
    const orderPath = `/pedidos/${String(draft.body.id)}`;
    await expect(
      database.pedido.findUnique({
        where: { id: String(draft.body.id) },
        select: { vendedorId: true },
      }),
    ).resolves.toEqual({ vendedorId: ids.juliana });
    await substitute.get(orderPath).expect(200);
    await expect(orderClients(substitute)).resolves.toEqual(["C9001"]);
    await substitute
      .post("/pedidos")
      .send({ clienteId: clients.ricardo })
      .expect(404);
    await substitute
      .get("/pedidos")
      .query({ vendedor: "Patrícia Lins" })
      .expect(403);
    const filtered = await manager
      .get("/pedidos")
      .query({ vendedor: "Patrícia Lins" })
      .expect(200);
    expect(filtered.body.total).toBe(1);

    const contact = {
      resultado: "VAI_VOLTAR_A_COMPRAR",
      proximaAcao: "Ligar na segunda.",
    };
    await substitute
      .post(`/clientes-em-risco/${risks.ricardo}/contato`)
      .send(contact)
      .expect(404);
    await substitute
      .post(`/clientes-em-risco/${risks.patricia}/contato`)
      .send(contact)
      .expect(200);

    await manager
      .post(`/substituicoes/${String(created.body.id)}/encerrar`)
      .expect(204);

    await expect(listedClients(substitute)).resolves.toEqual(["C9003"]);
    await substitute.get(`/clientes/${clients.patricia}`).expect(404);
    await substitute.get(orderPath).expect(404);
    await expect(orderClients(substitute)).resolves.toEqual([]);
    await expect(riskClients(substitute)).resolves.toEqual(["C9003"]);
    await covered.get(orderPath).expect(200);
  });

  it.each([
    ["before it starts", 1, 3],
    ["after it ends", -3, -1],
  ])("gives no access %s", async (_case, from, to) => {
    await insert("patricia", "juliana", today(from), today(to));
    const substitute = await signInAs("juliana");

    await expect(listedClients(substitute)).resolves.toEqual(["C9003"]);
    await substitute.get(`/clientes/${clients.patricia}`).expect(404);
    await substitute
      .post("/pedidos")
      .send({ clienteId: clients.patricia })
      .expect(404);
    await expect(riskClients(substitute)).resolves.toEqual(["C9003"]);
    await substitute
      .post(`/clientes-em-risco/${risks.patricia}/contato`)
      .send({ resultado: "SEM_RESPOSTA", proximaAcao: "Tentar de novo." })
      .expect(404);
  });

  it("creates only one of two overlapping requests sent together", async () => {
    const manager = await signInAs("gerente");

    for (let round = 0; round < 5; round += 1) {
      await database.substituicao.deleteMany();
      const responses = await Promise.all([
        create(manager, today(1), today(10)),
        create(manager, today(5), today(15)),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      await expect(database.substituicao.count()).resolves.toBe(1);
    }
  });

  it.each([
    ["VENDEDOR_INATIVO", "patricia", { ativo: false }],
    ["VENDEDOR_NAO_E_VENDEDOR", "patricia", { papel: "GERENTE" as const }],
    // The database refuses a VENDEDOR without a code, so the code is only
    // missing on someone who also left the role, and the role comes first.
    [
      "VENDEDOR_NAO_E_VENDEDOR",
      "patricia",
      { papel: "GERENTE" as const, codigoVendedor: null },
    ],
    ["SUBSTITUTO_INATIVO", "juliana", { ativo: false }],
    ["SUBSTITUTO_NAO_E_VENDEDOR", "juliana", { papel: "GERENTE" as const }],
  ] as const)("lists as %s, and ends", async (reason, user, change) => {
    const manager = await signInAs("gerente");
    const row = await insert("patricia", "juliana", today(), today(5));
    const where = { id: ids[user] };
    const situation = async () => {
      const response = await manager.get("/substituicoes").expect(200);
      return (
        response.body.itens as {
          situacao: string;
          motivoSemEfeito: string | null;
        }[]
      ).map((item) => [item.situacao, item.motivoSemEfeito]);
    };
    await expect(situation()).resolves.toEqual([["EM_VIGOR", null]]);

    await database.usuario.update({ where, data: change });
    try {
      await expect(situation()).resolves.toEqual([["SEM_EFEITO", reason]]);
      await manager.post(`/substituicoes/${row.id}/encerrar`).expect(204);
      await expect(situation()).resolves.toEqual([]);
    } finally {
      await database.usuario.update({
        where,
        data: {
          ativo: true,
          papel: "VENDEDOR",
          codigoVendedor: users[user].codigoVendedor,
        },
      });
    }
  });

  it("records the manager who created the substitution", async () => {
    const manager = await signInAs("gerente");

    await create(manager, today(1), today(2)).expect(201);

    await expect(
      database.substituicao.findFirst({ select: { criadoPorId: true } }),
    ).resolves.toEqual({ criadoPorId: ids.gerente });
  });
});
