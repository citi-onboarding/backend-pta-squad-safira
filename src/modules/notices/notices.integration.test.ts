import { execFileSync } from "node:child_process";

import request from "supertest";
import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { parseEnvironment } from "../../shared/config/env.js";
import {
  addDays,
  businessDate,
  daysBetween,
  toDateOnly,
  toUtcDate,
} from "../../shared/credit/business-date.js";
import type { Database } from "../../shared/database/create-database.js";
import type { StatusPedido } from "../../shared/database/generated/enums.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { noticesSchema } from "./notices.schemas.js";

let container: StartedTestContainer | undefined;
let database: Database | undefined;
let databaseUrl: string;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const seedPassword = "notices-integration-password";
const DAY = 86_400_000;
const createdOrders: string[] = [];

function integrationDatabase(): Database {
  if (!database) {
    throw new Error("The PostgreSQL integration database was not initialized.");
  }
  return database;
}

async function signInAsManager() {
  const agent = request.agent(app);
  await agent
    .post("/auth/login")
    .send({ email: "fernanda@distrilux.test", senha: seedPassword })
    .expect(200);
  return agent;
}

/** Writes an order with its status history; each entry is [status, days ago]. */
async function orderWithHistory(
  status: StatusPedido,
  history: [StatusPedido, number][],
) {
  const db = integrationDatabase();
  const client = await db.cliente.findUniqueOrThrow({
    where: { codigoErp: "C9002" },
  });
  const salesperson = await db.usuario.findUniqueOrThrow({
    where: { email: "patricia@distrilux.test" },
  });
  const order = await db.pedido.create({
    data: {
      clienteId: client.id,
      vendedorId: salesperson.id,
      status,
      totalCentavos: 125_000,
      criadoEm: new Date(Date.now() - 7 * DAY),
    },
  });
  createdOrders.push(order.id);
  let previous: StatusPedido | null = null;
  for (const [para, daysAgo] of history) {
    await db.historicoStatus.create({
      data: {
        pedidoId: order.id,
        de: previous,
        para,
        usuarioId: salesperson.id,
        em: new Date(Date.now() - daysAgo * DAY),
      },
    });
    previous = para;
  }
  return order;
}

describe("notices with PostgreSQL", () => {
  beforeAll(async () => {
    container = await new GenericContainer("postgres:17-alpine")
      .withEnvironment({
        POSTGRES_USER: "postgres",
        POSTGRES_PASSWORD: "postgres",
        POSTGRES_DB: "integration",
      })
      .withExposedPorts(5432)
      .withWaitStrategy(
        Wait.forLogMessage(/database system is ready to accept connections/, 2),
      )
      .start();
    databaseUrl = `postgresql://postgres:postgres@${container.getHost()}:${String(container.getMappedPort(5432))}/integration`;
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe" },
    );
    execFileSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        SEED_PASSWORD: seedPassword,
      },
      stdio: "pipe",
    });
    const { createDatabase } =
      await import("../../shared/database/create-database.js");
    const { createApp } = await import("../../app/create-app.js");
    database = createDatabase(databaseUrl);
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
      signInAttemptsPerMinute: 1000,
      erpClient: {} as ErpClient,
    });
  });

  // Each test starts from the seeded notices and no orders of its own.
  beforeEach(async () => {
    const db = integrationDatabase();
    await db.contrato.updateMany({
      data: { avisoTratadoEm: null, avisoTratadoPorId: null },
    });
    await db.historicoStatus.deleteMany({
      where: { pedidoId: { in: createdOrders } },
    });
    await db.pedido.deleteMany({ where: { id: { in: createdOrders } } });
    createdOrders.length = 0;
  });

  afterAll(async () => {
    try {
      await database?.$disconnect();
    } finally {
      await container?.stop();
    }
  });

  it("shows the two seeded contract notices, equal to their contract list items", async () => {
    const manager = await signInAsManager();

    const notices = noticesSchema.parse(
      (await manager.get("/avisos").expect(200)).body,
    );
    const list = await manager.get("/contratos").expect(200);
    const listed = (list.body as { contratos: { numero: string }[] }).contratos;

    expect(notices.contratos.map(({ numero }) => numero)).toEqual([
      "CT-SEED-03",
      "CT-SEED-02",
    ]);
    expect(notices.contratos).toEqual(
      listed.filter(({ numero }) =>
        ["CT-SEED-02", "CT-SEED-03"].includes(numero),
      ),
    );
  });

  it("drops a contract notice once a manager handles it", async () => {
    const manager = await signInAsManager();
    const seeded = await integrationDatabase().contrato.findUniqueOrThrow({
      where: { numero: "CT-SEED-02" },
    });

    await manager.post(`/contratos/${seeded.id}/aviso-tratado`).expect(200);

    const notices = noticesSchema.parse(
      (await manager.get("/avisos").expect(200)).body,
    );
    expect(notices.contratos.map(({ numero }) => numero)).toEqual([
      "CT-SEED-03",
    ]);
  });

  it("lists only orders still waiting for finance, from their latest entry", async () => {
    const waiting = await orderWithHistory("AGUARDANDO_FINANCEIRO", [
      ["RASCUNHO", 12],
      ["AGUARDANDO_FINANCEIRO", 10],
    ]);
    // Waited long before, then came back to finance a moment ago.
    await orderWithHistory("AGUARDANDO_FINANCEIRO", [
      ["AGUARDANDO_FINANCEIRO", 10],
      ["RASCUNHO", 9],
      ["AGUARDANDO_FINANCEIRO", 0],
    ]);
    for (const decided of ["APROVADO", "RECUSADO"] as const) {
      await orderWithHistory(decided, [
        ["AGUARDANDO_FINANCEIRO", 10],
        [decided, 9],
      ]);
    }
    for (const other of [
      "RASCUNHO",
      "BLOQUEADO_POR_CREDITO",
      "ENVIADO_AO_ERP",
    ] as const) {
      await orderWithHistory(other, [[other, 7]]);
    }
    const manager = await signInAsManager();

    const notices = noticesSchema.parse(
      (await manager.get("/avisos").expect(200)).body,
    );

    expect(notices.pedidos).toEqual([
      expect.objectContaining({
        id: waiting.id,
        numero: waiting.numero,
        cliente: expect.objectContaining({ codigoErp: "C9002" }),
        vendedor: expect.objectContaining({ nome: "Patrícia" }),
        totalCentavos: 125_000,
      }),
    ]);
  });

  it("leaves out an order without history, even one last updated long ago", async () => {
    const order = await orderWithHistory("AGUARDANDO_FINANCEIRO", []);
    await integrationDatabase().$executeRaw`
      UPDATE "Pedido" SET "atualizadoEm" = ${new Date(Date.now() - 7 * DAY)}
      WHERE id = ${order.id}`;
    const manager = await signInAsManager();

    const notices = noticesSchema.parse(
      (await manager.get("/avisos").expect(200)).body,
    );

    expect(notices.pedidos).toEqual([]);
  });

  it("keeps a handled notice out after its deadline passes", async () => {
    const db = integrationDatabase();
    const manager = await signInAsManager();
    const seeded = await db.contrato.findUniqueOrThrow({
      where: { numero: "CT-SEED-02" },
    });
    await manager.post(`/contratos/${seeded.id}/aviso-tratado`).expect(200);
    // Move the term so the notice deadline was yesterday in Recife and the
    // term goes on.
    const yesterday = addDays(businessDate(new Date()), -1);
    const shift = daysBetween(toDateOnly(seeded.dataLimiteAviso), yesterday);
    await db.contrato.update({
      where: { id: seeded.id },
      data: {
        fim: toUtcDate(addDays(toDateOnly(seeded.fim), shift)),
        dataLimiteAviso: toUtcDate(yesterday),
      },
    });

    const contract = await manager.get(`/contratos/${seeded.id}`).expect(200);
    const notices = noticesSchema.parse(
      (await manager.get("/avisos").expect(200)).body,
    );

    expect(contract.body).toMatchObject({
      situacao: "PRAZO_DE_AVISO_VENCIDO",
      avisoTratadoPorNome: "Fernanda Cavalcanti",
    });
    expect(notices.contratos.map(({ numero }) => numero)).not.toContain(
      "CT-SEED-02",
    );
    await db.contrato.update({
      where: { id: seeded.id },
      data: { fim: seeded.fim, dataLimiteAviso: seeded.dataLimiteAviso },
    });
  });
});
