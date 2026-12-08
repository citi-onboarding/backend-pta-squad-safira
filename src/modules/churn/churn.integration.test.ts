import { execFileSync } from "node:child_process";

import {
  GenericContainer,
  type StartedTestContainer,
  Wait,
} from "testcontainers";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  type ChurnRepository,
  dayMs,
  historyRun,
  loadChurnService,
  receivableRun,
  runAt,
  syntheticModel,
} from "../../../tests/churn-fixtures.js";
import {
  type Database,
  createDatabase,
} from "../../shared/database/create-database.js";

let container: StartedTestContainer | undefined;
let database: Database;
let activeIds: string[];
let contactUserId: string;

async function loadCalculation() {
  const { recalcularRisco } = await loadChurnService();
  const repositoryPath = "./churn.repository.ts";
  const { PrismaChurnRepository } = (await import(repositoryPath)) as {
    PrismaChurnRepository: new (database: Database) => ChurnRepository;
  };
  const model = syntheticModel();
  return (now = runAt) =>
    recalcularRisco({
      repository: new PrismaChurnRepository(database),
      model,
      now: () => now,
    });
}

function storedRisks() {
  return database.riscoChurn.findMany({
    orderBy: [{ calculadoEm: "asc" }, { clienteId: "asc" }],
  });
}

function previousRisk(
  clienteId: string,
  calculadoEm: Date,
  versaoModelo: string,
) {
  return database.riscoChurn.create({
    data: {
      clienteId,
      calculadoEm,
      versaoModelo,
      faixa: "ALTO",
      probabilidade: 0.9,
      motivoPrincipal: "Synthetic earlier risk",
      contatoRegistradoEm: new Date(calculadoEm.getTime() + 1000),
      contatoRegistradoPorId: contactUserId,
    },
  });
}

describe("churn scoring with PostgreSQL", () => {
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
      { env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe" },
    );
    database = createDatabase(databaseUrl);

    const customers = await database.cliente.createManyAndReturn({
      data: (["ATIVO", "ATIVO", "BLOQUEADO", "INATIVO"] as const).map(
        (status, index) => ({
          codigoErp: `SYNTHETIC-${String(index)}`,
          razaoSocial: "Synthetic churn customer",
          cnpj: `synthetic-tax-id-${String(index)}`,
          cidade: "Recife",
          uf: "PE",
          segmento: "Synthetic retail",
          codigoVendedor: "Synthetic salesperson",
          limiteCreditoCentavos: 100_000,
          status,
          atualizadoNoErpEm: runAt,
        }),
      ),
    });
    activeIds = customers
      .filter(({ status }) => status === "ATIVO")
      .map(({ id }) => id)
      .sort();
    const contactUser = await database.usuario.create({
      data: {
        nome: "Synthetic manager",
        email: "synthetic-manager@churn.test",
        senhaHash: "synthetic-placeholder",
        papel: "GERENTE",
      },
    });
    contactUserId = contactUser.id;
    const [buyer] = activeIds;
    if (buyer === undefined)
      throw new Error("Expected a synthetic active buyer");
    await database.titulo.createMany({
      data: (["PLANILHA", "ERP"] as const).map((origem, index) => ({
        clienteId: buyer,
        numero: `synthetic-title-${String(index)}`,
        pedidoErp: `synthetic-order-${String(index)}`,
        parcela: 1,
        emissao: new Date(index === 0 ? "2026-09-30" : "2026-11-28"),
        vencimento: new Date("2026-12-08"),
        status: "EM_ABERTO",
        origem,
        valorCentavos: 20_000,
      })),
    });
    await database.registroSincronizacao.createMany({
      data: [historyRun(), receivableRun()].map(({ relatorio, ...run }) => ({
        ...run,
        ...(relatorio === null ? {} : { relatorio }),
      })),
    });
  });

  beforeEach(async () => {
    await database.riscoChurn.deleteMany();
  });

  afterAll(async () => {
    await database?.$disconnect();
    await container?.stop();
  });

  it("publishes one complete batch for active customers and retains the seeded contact", async () => {
    const [customerId] = activeIds;
    if (customerId === undefined)
      throw new Error("Expected an active customer");
    const previous = await previousRisk(
      customerId,
      new Date("2026-12-08T03:00:00.000Z"),
      "seed",
    );

    const calculate = await loadCalculation();
    await calculate();

    const risks = await storedRisks();
    expect(risks).toHaveLength(3);
    expect(risks[0]).toEqual(previous);
    const batch = risks.filter(({ versaoModelo }) => versaoModelo !== "seed");
    expect(batch.map(({ clienteId }) => clienteId)).toEqual(activeIds);
    for (const risk of batch) {
      expect(risk).toMatchObject({
        calculadoEm: runAt,
        versaoModelo: "synthetic-model",
        contatoRegistradoEm: null,
        contatoRegistradoPorId: null,
      });
      expect(risk.probabilidade).toBeGreaterThanOrEqual(0);
      expect(risk.probabilidade).toBeLessThanOrEqual(1);
    }
  });

  it("rolls back all new rows when the second insert fails and allows a later retry", async () => {
    const [customerId] = activeIds;
    if (customerId === undefined)
      throw new Error("Expected an active customer");
    const previous = await previousRisk(
      customerId,
      new Date(runAt.getTime() - 7 * dayMs),
      "previous-model",
    );

    await database.$executeRaw`CREATE SEQUENCE churn_test_insert_attempts`;
    await database.$executeRaw`
      CREATE FUNCTION churn_test_fail_second_insert() RETURNS trigger
        LANGUAGE plpgsql AS $$
      BEGIN
        IF nextval('churn_test_insert_attempts') = 2 THEN
          RAISE EXCEPTION 'Synthetic second churn insert failure';
        END IF;
        RETURN NEW;
      END;
      $$
    `;
    await database.$executeRaw`
      CREATE TRIGGER churn_test_fail_second_insert
      BEFORE INSERT ON "RiscoChurn" FOR EACH ROW
      EXECUTE FUNCTION churn_test_fail_second_insert()
    `;
    let calculate: Awaited<ReturnType<typeof loadCalculation>>;
    try {
      calculate = await loadCalculation();
      const [outcome] = await Promise.allSettled([calculate()]);
      const attempts = await database.$queryRaw<{ attempts: string }[]>`
        SELECT last_value::text AS attempts FROM churn_test_insert_attempts
      `;
      expect(
        attempts,
        outcome.status === "rejected" ? String(outcome.reason) : "",
      ).toEqual([{ attempts: "2" }]);
      expect(await storedRisks()).toEqual([previous]);
    } finally {
      await database.$executeRaw`DROP TRIGGER churn_test_fail_second_insert ON "RiscoChurn"`;
      await database.$executeRaw`DROP FUNCTION churn_test_fail_second_insert()`;
      await database.$executeRaw`DROP SEQUENCE churn_test_insert_attempts`;
    }

    const retryAt = new Date(runAt.getTime() + dayMs);
    await calculate(retryAt);
    const risks = await storedRisks();
    expect(risks[0]).toEqual(previous);
    expect(risks.slice(1).map(({ calculadoEm }) => calculadoEm)).toEqual([
      retryAt,
      retryAt,
    ]);
  });

  it("serializes concurrent attempts with distinct execution timestamps", async () => {
    const calculate = await loadCalculation();
    const otherRunAt = new Date(runAt.getTime() + 60_000);
    await Promise.all([calculate(), calculate(otherRunAt)]);

    const risks = await storedRisks();
    expect(risks.map(({ clienteId }) => clienteId)).toEqual(activeIds);
    expect(
      new Set(risks.map(({ calculadoEm }) => calculadoEm.getTime())).size,
    ).toBe(1);
  });
});
