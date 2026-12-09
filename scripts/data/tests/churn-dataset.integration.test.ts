import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  GenericContainer,
  type StartedTestContainer,
  Wait,
} from "testcontainers";
import {
  afterAll,
  afterEach,
  assert,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  checkChurnCoverage,
  readChurnCoverageRuns,
} from "../../../src/shared/churn/churn-source.js";
import {
  type Database,
  createDatabase,
} from "../../../src/shared/database/create-database.js";

let container: StartedTestContainer | undefined;
let database: Database | undefined;
let databaseUrl: string;
let clienteId: string;
let output: string | undefined;

function syncRun(
  started: string,
  modo: "COMPLETA" | "INCREMENTAL",
  skipped = 0,
) {
  const iniciouEm = new Date(started);
  return {
    tipo: "SINCRONIZACAO_TITULOS" as const,
    iniciouEm,
    terminouEm: new Date(iniciouEm.getTime() + 30_000),
    resultado: skipped === 0 ? ("SUCESSO" as const) : ("PARCIAL" as const),
    pendencias: skipped,
    erros: skipped,
    relatorio: { modo },
  };
}

function exportDataset(folder: string) {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "scripts/data/run-churn-dataset.ts",
      "--output",
      folder,
    ],
    {
      encoding: "utf8",
      timeout: 30_000,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        DOTENV_CONFIG_QUIET: "true",
      },
    },
  );
  if (result.error) throw result.error;
  return result;
}

function title(
  cliente: string,
  numero: string,
  pedidoErp: string,
  issue: string,
  origem: "ERP" | "PLANILHA",
  valorCentavos: number,
  parcela = 1,
) {
  const emissao = new Date(issue);
  return {
    clienteId: cliente,
    numero,
    pedidoErp,
    parcela,
    emissao,
    vencimento: emissao,
    pagamento: emissao,
    status: "PAGO" as const,
    origem,
    valorCentavos,
  };
}

describe("churn dataset command with PostgreSQL", () => {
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

    databaseUrl =
      "postgresql://postgres:postgres@" +
      container.getHost() +
      ":" +
      String(container.getMappedPort(5432)) +
      "/integration";
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      {
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: "pipe",
      },
    );
    const fixtureDatabase = createDatabase(databaseUrl);
    database = fixtureDatabase;
    const [buyer, coverageCustomer] = await Promise.all(
      ["C0001", "C0002"].map((codigoErp) =>
        fixtureDatabase.cliente.create({
          data: {
            codigoErp,
            razaoSocial: "Private test company",
            cnpj: codigoErp,
            cidade: "Recife",
            uf: "PE",
            segmento: "Retail",
            codigoVendedor: "V001",
            limiteCreditoCentavos: 100_000,
            status: "ATIVO",
            atualizadoNoErpEm: new Date("2027-01-30T12:00:00Z"),
          },
        }),
      ),
    );
    assert(buyer && coverageCustomer);
    clienteId = buyer.id;
    await database.titulo.createMany({
      data: [
        title(
          coverageCustomer.id,
          "anchor",
          "anchor",
          "2026-01-01",
          "ERP",
          100,
        ),
        title(buyer.id, "early-erp", "early-erp", "2026-09-29", "ERP", 200),
        title(buyer.id, "sept", "sept", "2026-09-30", "PLANILHA", 100),
        title(buyer.id, "oct", "oct", "2026-10-01", "ERP", 250),
        title(buyer.id, "oct", "oct", "2026-10-01", "ERP", 350, 2),
        title(buyer.id, "sheet-oct", "oct", "2026-10-01", "PLANILHA", 900),
        title(
          coverageCustomer.id,
          "horizon-previous",
          "horizon-previous",
          "2027-01-28",
          "ERP",
          100,
        ),
        title(
          coverageCustomer.id,
          "horizon",
          "horizon",
          "2027-01-29",
          "PLANILHA",
          100,
        ),
      ],
    });
    await database.registroSincronizacao.create({
      data: {
        tipo: "CARGA_HISTORICO",
        iniciouEm: new Date("2026-10-01T12:00:00Z"),
        terminouEm: new Date("2026-10-01T12:01:00Z"),
        resultado: "SUCESSO",
      },
    });
  });

  beforeEach(async () => {
    assert(database);
    await database.registroSincronizacao.deleteMany({
      where: { tipo: "SINCRONIZACAO_TITULOS" },
    });
    output = await mkdtemp(join(tmpdir(), "churn-postgres-"));
  });

  afterEach(async () => {
    if (output !== undefined) {
      await rm(output, { recursive: true, force: true });
      output = undefined;
    }
  });

  afterAll(async () => {
    try {
      await database?.$disconnect();
    } finally {
      await container?.stop();
    }
  });

  it("uses PostgreSQL to export September and October purchases without counting installments twice", async () => {
    assert(database);
    await database.registroSincronizacao.createMany({
      data: [
        syncRun("2026-12-12T12:00:00Z", "INCREMENTAL", 1),
        syncRun("2027-01-31T01:00:00Z", "COMPLETA"),
      ],
    });
    const previousTitles = await database.titulo.findMany({
      orderBy: { id: "asc" },
    });
    assert(output);
    const result = exportDataset(output);
    expect(result.status, result.stderr).toBe(0);

    const [header, ...lines] = (
      await readFile(join(output, "churn-dataset.csv"), "utf8")
    )
      .trimEnd()
      .split(/\r?\n/u);
    assert(header);
    const october = lines.find((line) =>
      line.startsWith(clienteId + ",2026-10-31,"),
    );
    assert(october);
    const values = october.split(",");
    const row = Object.fromEntries(
      header.split(",").map((field, index) => [field, values[index]]),
    );
    expect(row).toMatchObject({
      diasDesdeUltimaCompra: "30",
      compras90Dias: "3",
      ticketMedioCentavos: "600",
      segmento: "retail",
      uf: "PE",
    });
    expect(result.stdout).toMatch(/2026-10-31: \d+ rows, \d+ positive/u);
    expect(result.stdout).not.toContain("2026-11-30:");
    expect(await database.titulo.findMany({ orderBy: { id: "asc" } })).toEqual(
      previousTitles,
    );
  });

  it("counts the last complete business day in Recife rather than the UTC day", async () => {
    assert(database);
    await database.registroSincronizacao.create({
      data: syncRun("2027-01-30T01:00:00Z", "COMPLETA"),
    });
    assert(output);
    const result = exportDataset(output);
    expect(result.status, result.stderr).toBe(0);
    const cutoffs = (await readFile(join(output, "churn-dataset.csv"), "utf8"))
      .trimEnd()
      .split(/\r?\n/u)
      .slice(1)
      .map((line) => line.split(",")[1]);
    expect(cutoffs).toContain("2026-09-30");
    expect(cutoffs).not.toContain("2026-10-31");
  });

  it("rejects export when unresolved receivables remain after the latest successful run", async () => {
    assert(database);
    await database.registroSincronizacao.createMany({
      data: [
        syncRun("2026-10-01T12:00:00Z", "COMPLETA"),
        syncRun("2026-12-12T12:00:00Z", "INCREMENTAL"),
        syncRun("2027-01-31T01:00:00Z", "INCREMENTAL", 1),
      ],
    });
    assert(output);
    const file = join(output, "churn-dataset.csv");
    await writeFile(file, "previous");
    const result = exportDataset(output);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/coverage is incomplete/u);
    expect(await readFile(file, "utf8")).toBe("previous");
  });

  it("rejects export when only an incremental success is recorded", async () => {
    assert(database);
    await database.registroSincronizacao.create({
      data: syncRun("2027-01-31T01:00:00Z", "INCREMENTAL"),
    });
    assert(output);
    const result = exportDataset(output);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/coverage is incomplete/u);
  });

  describe("receivable coverage read", () => {
    it("returns completed history and only receivable runs from the latest clean full baseline", async () => {
      assert(database);
      const earlierFull = syncRun("2026-10-02T12:00:00Z", "COMPLETA");
      const earlierPartial = syncRun("2026-11-01T12:00:00Z", "INCREMENTAL", 1);
      const latestFull = syncRun("2026-12-01T12:00:00Z", "COMPLETA");
      const latestIncremental = syncRun("2026-12-02T12:00:00Z", "INCREMENTAL");
      await database.registroSincronizacao.createMany({
        data: [earlierFull, earlierPartial, latestFull, latestIncremental],
      });

      const runs = await readChurnCoverageRuns(database);

      expect(runs).toContainEqual(
        expect.objectContaining({
          tipo: "CARGA_HISTORICO",
          resultado: "SUCESSO",
          terminouEm: new Date("2026-10-01T12:01:00Z"),
        }),
      );
      expect(
        runs
          .filter(({ tipo }) => tipo === "SINCRONIZACAO_TITULOS")
          .map(({ iniciouEm }) => iniciouEm.toISOString())
          .sort(),
      ).toEqual([
        latestFull.iniciouEm.toISOString(),
        latestIncremental.iniciouEm.toISOString(),
      ]);
    });

    it("reports missing full coverage when history and incremental success exist", async () => {
      assert(database);
      await database.registroSincronizacao.create({
        data: syncRun("2026-12-02T12:00:00Z", "INCREMENTAL"),
      });

      const runs = await readChurnCoverageRuns(database);

      expect(checkChurnCoverage(runs)).toEqual({
        ready: false,
        reason: "missing-full-receivable-sync",
      });
    });
  });
});
