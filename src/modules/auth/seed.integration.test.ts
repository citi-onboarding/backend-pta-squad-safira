import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VERSAO_MODELO_SEED } from "../../shared/churn/model-version.js";
import type { Environment } from "../../shared/config/env.js";
import type { Database } from "../../shared/database/create-database.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";

let container: StartedTestContainer;
let databaseUrl: string;
let database: Database;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const seedPassword = "seed-integration-password";
const seededUsers = [
  { email: "fernanda@distrilux.test", papel: "GERENTE", manageUsers: 403 },
  { email: "sergio@distrilux.test", papel: "FINANCEIRO", manageUsers: 403 },
  { email: "lucas@distrilux.test", papel: "ADMINISTRADOR", manageUsers: 200 },
  { email: "patricia@distrilux.test", papel: "VENDEDOR", manageUsers: 403 },
  { email: "juliana@distrilux.test", papel: "VENDEDOR", manageUsers: 403 },
];

function runSeed(password: string) {
  execFileSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl, SEED_PASSWORD: password },
    stdio: "pipe",
  });
}

describe("development seed", () => {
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
    databaseUrl = `postgresql://postgres:postgres@${container.getHost()}:${String(container.getMappedPort(5432))}/integration`;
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
    const environment: Environment = {
      NODE_ENV: "test",
      SERVER_HOST: "0.0.0.0",
      SERVER_PORT: 3001,
      LOG_LEVEL: "silent",
      CORS_ORIGINS: "http://localhost:5173",
      DATABASE_URL: databaseUrl,
      ERP_API_URL: "https://erp.example.com",
      ERP_API_KEY: "erp-test-key",
      SESSION_SECRET: "a-test-secret-that-is-long-enough-for-hs256",
      TRUST_PROXY: 0,
      corsOrigins: ["http://localhost:5173"],
    };
    app = createApp({ database, environment, erpClient: {} as ErpClient });
  });

  afterAll(async () => {
    await database.$disconnect();
    await container.stop();
  });

  it("stops without SEED_PASSWORD and creates no user", async () => {
    expect(() => {
      runSeed("");
    }).toThrow();
    await expect(database.usuario.count()).resolves.toBe(0);
  });

  it("links the seeded salesperson to the ERP salesperson name of the seeded clients", async () => {
    runSeed(seedPassword);

    const salesperson = await database.usuario.findUniqueOrThrow({
      where: { email: "patricia@distrilux.test" },
    });
    expect(salesperson.codigoVendedor).toBe("Patrícia Lins");
    await expect(
      database.cliente.count({ where: { codigoVendedor: "Patrícia Lins" } }),
    ).resolves.toBeGreaterThan(0);
  });

  it("gives each seeded salesperson a portfolio of their own", async () => {
    runSeed(seedPassword);

    for (const [email, codigoVendedor] of [
      ["patricia@distrilux.test", "Patrícia Lins"],
      ["juliana@distrilux.test", "Juliana Freitas"],
    ] as const) {
      const salesperson = await database.usuario.findUniqueOrThrow({
        where: { email },
      });
      expect(salesperson).toMatchObject({ papel: "VENDEDOR", codigoVendedor });
      await expect(
        database.cliente.count({ where: { codigoVendedor } }),
      ).resolves.toBeGreaterThan(0);
    }
  });

  it("creates one user per role who can sign in, and only the administrator manages users", async () => {
    runSeed(seedPassword);

    for (const { email, papel, manageUsers } of seededUsers) {
      const agent = request.agent(app);
      await agent
        .post("/auth/login")
        .send({ email, senha: seedPassword })
        .expect(200);
      const me = await agent.get("/auth/me").expect(200);
      expect(me.body.papel).toBe(papel);
      await agent.get("/users").expect(manageUsers);
    }
  });

  // S3T05: until the churn model (S3T06) runs, the seed shows one risk
  // calculation with receivables, so the list has revenue and last purchase.
  it("seeds a churn-risk calculation with receivables, shown on the list", async () => {
    runSeed(seedPassword);
    runSeed(seedPassword);

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Recife",
    }).format(new Date());
    const lastPurchase = new Date(`${today}T00:00:00Z`);
    lastPurchase.setUTCDate(lastPurchase.getUTCDate() - 75);

    await expect(
      database.riscoChurn.count({
        where: { versaoModelo: VERSAO_MODELO_SEED },
      }),
    ).resolves.toBe(2);
    const agent = request.agent(app);
    await agent
      .post("/auth/login")
      .send({ email: "fernanda@distrilux.test", senha: seedPassword })
      .expect(200);
    const response = await agent.get("/clientes-em-risco").expect(200);

    expect(response.body.itens).toMatchObject([
      {
        cliente: {
          codigoErp: "C9001",
          razaoSocial: "Construtora Exemplo Ltda",
        },
        codigoVendedor: "Patrícia Lins",
        faixa: "ALTO",
        motivoPrincipal: "Está há 75 dias sem comprar.",
        ultimaCompraEm: lastPurchase.toISOString().slice(0, 10),
        contato: null,
        contatoAtrasado: false,
      },
      {
        cliente: {
          codigoErp: "C9005",
          razaoSocial: "Elétrica Exemplo Ltda",
          segmento: "Revenda",
        },
        codigoVendedor: "Patrícia Lins",
        faixa: "MEDIO",
        motivoPrincipal: "Comprou 40% menos nos últimos 3 meses.",
        prazoContato: null,
      },
    ]);
    // The start of the seed day in Recife, never later than the run itself.
    expect(response.body.calculadoEm).toBe(`${today}T03:00:00.000Z`);
    for (const item of response.body.itens) {
      expect(item.faturamento12MesesCentavos).toBeGreaterThan(0);
    }

    // Juliana's clients (C9003 and C9004) get no seed risk, so her list is
    // empty and never shows Patrícia's clients.
    await expect(
      database.riscoChurn.count({
        where: { cliente: { codigoVendedor: "Juliana Freitas" } },
      }),
    ).resolves.toBe(0);
    const juliana = request.agent(app);
    await juliana
      .post("/auth/login")
      .send({ email: "juliana@distrilux.test", senha: seedPassword })
      .expect(200);
    const julianaList = await juliana.get("/clientes-em-risco").expect(200);
    expect(julianaList.body.itens).toEqual([]);
  });

  // PM review of PR #53: a seed run on an earlier day must not start the
  // ALTO run, or C9001 is already late right after a new seed.
  it("replaces the seed calculation of an earlier day", async () => {
    await database.riscoChurn.deleteMany();
    const client = await database.cliente.findUniqueOrThrow({
      where: { codigoErp: "C9001" },
    });
    await database.riscoChurn.create({
      data: {
        clienteId: client.id,
        calculadoEm: new Date("2026-11-02T03:00:00.000Z"),
        probabilidade: 0.82,
        faixa: "ALTO",
        motivoPrincipal: "Está há 75 dias sem comprar.",
        versaoModelo: VERSAO_MODELO_SEED,
      },
    });

    runSeed(seedPassword);

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Recife",
    }).format(new Date());
    await expect(
      database.riscoChurn.findMany({
        where: { versaoModelo: VERSAO_MODELO_SEED },
        select: { calculadoEm: true },
      }),
    ).resolves.toEqual([
      { calculadoEm: new Date(`${today}T03:00:00.000Z`) },
      { calculadoEm: new Date(`${today}T03:00:00.000Z`) },
    ]);
    const agent = request.agent(app);
    await agent
      .post("/auth/login")
      .send({ email: "fernanda@distrilux.test", senha: seedPassword })
      .expect(200);
    const response = await agent.get("/clientes-em-risco").expect(200);
    expect(response.body.itens[0]).toMatchObject({
      cliente: { codigoErp: "C9001" },
      contatoAtrasado: false,
    });
  });

  // Review of PR #53: on a database the churn model already scored, the seed
  // must not hide the real calculation behind a newer seed one.
  it("writes no seed calculation when a real calculation exists", async () => {
    await database.riscoChurn.deleteMany();
    const client = await database.cliente.findUniqueOrThrow({
      where: { codigoErp: "C9001" },
    });
    const real = new Date("2026-11-30T09:00:00.000Z");
    await database.riscoChurn.create({
      data: {
        clienteId: client.id,
        calculadoEm: real,
        probabilidade: 0.4,
        faixa: "MEDIO",
        motivoPrincipal: "Comprou menos nos últimos 3 meses.",
        versaoModelo: "2026.11",
      },
    });

    runSeed(seedPassword);

    await expect(
      database.riscoChurn.count({
        where: { versaoModelo: VERSAO_MODELO_SEED },
      }),
    ).resolves.toBe(0);
    const agent = request.agent(app);
    await agent
      .post("/auth/login")
      .send({ email: "fernanda@distrilux.test", senha: seedPassword })
      .expect(200);
    const response = await agent.get("/clientes-em-risco").expect(200);
    expect(response.body.calculadoEm).toBe(real.toISOString());
  });
});
