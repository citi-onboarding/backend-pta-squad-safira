import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import request from "supertest";
import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { parseEnvironment } from "../../shared/config/env.js";
import { contractListItemSchema } from "../../shared/contracts/contract-list-item.schemas.js";
import { addDays, businessDate } from "../../shared/credit/business-date.js";
import type { Database } from "../../shared/database/create-database.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import {
  CONTRACT_PROBLEM_TYPES,
  contractCreateProblemSchema,
  contractDetailSchema,
  contractListSchema,
} from "./contracts.schemas.js";
import type { CreateContract } from "./contracts.service.js";

let container: StartedTestContainer | undefined;
let database: Database | undefined;
let databaseUrl: string;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;
let clientId: string;

const seedPassword = "contracts-integration-password";
const path = "/contratos";
const apiNumbers = [
  "CT-EX-FLOW",
  "CT-EX-DUPLICATE",
  "CT-EX-RACE",
  "CT-EX-MISSING-CLIENT",
  "CT-EX-MISSING-DOCUMENT",
  "CT-EX-WITH-DOCUMENT",
  "CT-EX-DOCUMENT-TWICE",
  "CT-EX-DOCUMENT-AGAIN",
  "CT-EX-INVALID-DOCUMENT",
  "CT-EX-DOCUMENT-ROLLBACK",
  "CT-EX-DOCUMENT-RACE-A",
  "CT-EX-DOCUMENT-RACE-B",
  "CT-EX-DOCUMENT-DOUBLE-CLICK",
  "CT-EX-CORRECTED-CLIENT",
  "CT-EX-NOTICE",
  "CT-EX-NOTICE-RACE",
  "CT-EX-NO-NOTICE",
] as const;
const seedNumbers = ["CT-SEED-01", "CT-SEED-02", "CT-SEED-03", "CT-SEED-04"];
const seedSummary = { emDia: 1, avisar: 1, prazoDeAvisoVencido: 1, vencido: 1 };

function integrationDatabase(): Database {
  if (!database) {
    throw new Error("The PostgreSQL integration database was not initialized.");
  }
  return database;
}

function runSeed() {
  execFileSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      SEED_PASSWORD: seedPassword,
    },
    stdio: "pipe",
  });
}

async function signInAsManager() {
  const agent = request.agent(app);
  await agent
    .post("/auth/login")
    .send({ email: "fernanda@distrilux.test", senha: seedPassword })
    .expect(200);
  return agent;
}

function createBody(numero: (typeof apiNumbers)[number]): CreateContract {
  return {
    numero,
    clienteId: clientId,
    inicio: "2026-10-01",
    fim: "2027-01-14",
    avisoPrevioDias: 30,
    antecedenciaAvisoDias: 60,
    renovacaoAutomatica: true,
    temAditivo: true,
    arquivo: `${numero}.pdf`,
  };
}

describe("contracts with PostgreSQL", () => {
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
    runSeed();
    const client = await database.cliente.findUniqueOrThrow({
      where: { codigoErp: "C9001" },
    });
    clientId = client.id;
  });

  afterAll(async () => {
    try {
      await database?.$disconnect();
    } finally {
      await container?.stop();
    }
  });

  describe("contract creation", () => {
    afterEach(async () => {
      await database?.contrato.deleteMany({
        where: { numero: { in: [...apiNumbers] } },
      });
    });

    it("saves the reviewed term and persisted deadline, then lists and reads the contract", async () => {
      const manager = await signInAsManager();
      const body = createBody("CT-EX-FLOW");
      const created = await manager.post(path).send(body).expect(201);
      const detail = contractDetailSchema.parse(created.body);

      expect(detail).toMatchObject({
        numero: body.numero,
        cliente: { id: clientId, codigoErp: "C9001" },
        inicio: body.inicio,
        fim: body.fim,
        avisoPrevioDias: 30,
        antecedenciaAvisoDias: 60,
        renovacaoAutomatica: true,
        temAditivo: true,
        dataLimiteAviso: "2026-12-15",
        avisoTratadoEm: null,
        prazoPagamentoDias: null,
        volumeMinimoCentavos: null,
        documentoId: null,
      });

      const stored = await integrationDatabase().contrato.findUniqueOrThrow({
        where: { id: detail.id },
      });
      expect(stored.dataLimiteAviso).toEqual(new Date("2026-12-15T00:00:00Z"));

      const listed = await manager.get(path).expect(200);
      const list = contractListSchema.parse(listed.body);
      const listItem = contractListItemSchema.strip().parse(detail);
      expect(list.contratos).toContainEqual(listItem);

      const fetched = await manager.get(`${path}/${detail.id}`).expect(200);
      expect(contractDetailSchema.parse(fetched.body)).toEqual(detail);
    });

    it.each([
      ["CT-EX-MISSING-CLIENT", "clienteId", "CLIENTE_NAO_ENCONTRADO"],
      ["CT-EX-MISSING-DOCUMENT", "documentoId", "DOCUMENTO_NAO_ENCONTRADO"],
    ] as const)(
      "returns 422 for a sales manager submitting %s with a missing %s",
      async (number, field, codigo) => {
        const manager = await signInAsManager();
        const body = { ...createBody(number), [field]: randomUUID() };

        const rejected = await manager
          .post(path)
          .send(body)
          .expect(422)
          .expect("Content-Type", /application\/problem\+json/);

        expect(contractCreateProblemSchema.parse(rejected.body)).toMatchObject({
          status: 422,
          type: CONTRACT_PROBLEM_TYPES[codigo],
          codigo,
        });
        await expect(
          integrationDatabase().contrato.findUnique({
            where: { numero: body.numero },
          }),
        ).resolves.toBeNull();
      },
    );

    // IA-04: a contract document awaiting confirmation, as the triage leaves it.
    async function contractDocument(
      overrides: {
        tipo?: "CONTRATO" | "PEDIDO";
        situacao?: string;
        clienteId?: string;
      } = {},
    ) {
      const db = integrationDatabase();
      const sender = await db.usuario.findFirstOrThrow({
        where: { papel: "GERENTE" },
        select: { id: true },
      });
      return db.documento.create({
        data: {
          arquivo: "contrato-revisado.pdf",
          clienteId: overrides.clienteId ?? clientId,
          tipo: overrides.tipo ?? "CONTRATO",
          situacao: (overrides.situacao ??
            "AGUARDANDO_CONFIRMACAO") as "AGUARDANDO_CONFIRMACAO",
          enviadoPorId: sender.id,
        },
        select: { id: true },
      });
    }

    it("saves the contract and confirms its document in the same transaction", async () => {
      const manager = await signInAsManager();
      const body = createBody("CT-EX-WITH-DOCUMENT");
      const db = integrationDatabase();
      const document = await contractDocument();
      const fernanda = await db.usuario.findFirstOrThrow({
        where: { email: "fernanda@distrilux.test" },
        select: { id: true },
      });

      const created = await manager
        .post(path)
        .send({ ...body, documentoId: document.id })
        .expect(201);
      const detail = contractDetailSchema.parse(created.body);

      expect(detail.documentoId).toBe(document.id);
      const confirmed = await db.documento.findUniqueOrThrow({
        where: { id: document.id },
        select: { situacao: true, confirmadoPorId: true, confirmadoEm: true },
      });
      expect(confirmed.situacao).toBe("CONFIRMADO");
      expect(confirmed.confirmadoPorId).toBe(fernanda.id);
      expect(confirmed.confirmadoEm).toBeInstanceOf(Date);
    });

    // The triage may identify the wrong customer; the manager corrects it.
    it("saves the client chosen in review even when the triage identified another", async () => {
      const manager = await signInAsManager();
      const db = integrationDatabase();
      const triaged = await db.cliente.findUniqueOrThrow({
        where: { codigoErp: "C9002" },
        select: { id: true },
      });
      const document = await contractDocument({ clienteId: triaged.id });

      const created = await manager
        .post(path)
        .send({
          ...createBody("CT-EX-CORRECTED-CLIENT"),
          documentoId: document.id,
        })
        .expect(201);

      expect(contractDetailSchema.parse(created.body)).toMatchObject({
        cliente: { id: clientId },
        documentoId: document.id,
      });
      await expect(
        db.documento.findUniqueOrThrow({
          where: { id: document.id },
          select: { situacao: true },
        }),
      ).resolves.toEqual({ situacao: "CONFIRMADO" });
    });

    it("returns 409 DOCUMENTO_JA_CONFIRMADO when the document is saved again", async () => {
      const manager = await signInAsManager();
      const document = await contractDocument();
      await manager
        .post(path)
        .send({
          ...createBody("CT-EX-DOCUMENT-TWICE"),
          documentoId: document.id,
        })
        .expect(201);

      const again = await manager
        .post(path)
        .send({
          ...createBody("CT-EX-DOCUMENT-AGAIN"),
          documentoId: document.id,
        })
        .expect(409);

      expect(contractCreateProblemSchema.parse(again.body).codigo).toBe(
        "DOCUMENTO_JA_CONFIRMADO",
      );
      await expect(
        integrationDatabase().contrato.findUnique({
          where: { numero: "CT-EX-DOCUMENT-AGAIN" },
        }),
      ).resolves.toBeNull();
    });

    it.each([
      ["an order document", { tipo: "PEDIDO" as const }],
      ["a discarded contract", { situacao: "DESCARTADO" }],
      ["an unread contract", { situacao: "ERRO" }],
    ])("returns 422 DOCUMENTO_INVALIDO for %s", async (_label, overrides) => {
      const manager = await signInAsManager();
      const document = await contractDocument(overrides);

      const refused = await manager
        .post(path)
        .send({
          ...createBody("CT-EX-INVALID-DOCUMENT"),
          documentoId: document.id,
        })
        .expect(422);

      expect(contractCreateProblemSchema.parse(refused.body).codigo).toBe(
        "DOCUMENTO_INVALIDO",
      );
      await expect(
        integrationDatabase().contrato.findUnique({
          where: { numero: "CT-EX-INVALID-DOCUMENT" },
        }),
      ).resolves.toBeNull();
    });

    it("keeps the document awaiting confirmation when the contract fails", async () => {
      const manager = await signInAsManager();
      await manager
        .post(path)
        .send(createBody("CT-EX-DOCUMENT-ROLLBACK"))
        .expect(201);
      const document = await contractDocument();

      const refused = await manager
        .post(path)
        .send({
          ...createBody("CT-EX-DOCUMENT-ROLLBACK"),
          documentoId: document.id,
        })
        .expect(409);

      expect(contractCreateProblemSchema.parse(refused.body).codigo).toBe(
        "CONTRATO_JA_CADASTRADO",
      );
      await expect(
        integrationDatabase().documento.findUniqueOrThrow({
          where: { id: document.id },
          select: { situacao: true, confirmadoPorId: true },
        }),
      ).resolves.toEqual({
        situacao: "AGUARDANDO_CONFIRMACAO",
        confirmadoPorId: null,
      });
    });

    it("confirms a document once when two saves race", async () => {
      const [firstManager, secondManager] = await Promise.all([
        signInAsManager(),
        signInAsManager(),
      ]);
      const document = await contractDocument();

      const responses = await Promise.all([
        firstManager.post(path).send({
          ...createBody("CT-EX-DOCUMENT-RACE-A"),
          documentoId: document.id,
        }),
        secondManager.post(path).send({
          ...createBody("CT-EX-DOCUMENT-RACE-B"),
          documentoId: document.id,
        }),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      const conflict = responses.find(({ status }) => status === 409);
      expect(contractCreateProblemSchema.parse(conflict?.body).codigo).toBe(
        "DOCUMENTO_JA_CONFIRMADO",
      );
      await expect(
        integrationDatabase().contrato.count({
          where: { documentoId: document.id },
        }),
      ).resolves.toBe(1);
    });

    // The same form sent twice: the document answers, not the number.
    it("answers DOCUMENTO_JA_CONFIRMADO when the same form is saved twice at once", async () => {
      const [firstManager, secondManager] = await Promise.all([
        signInAsManager(),
        signInAsManager(),
      ]);
      const document = await contractDocument();
      const body = {
        ...createBody("CT-EX-DOCUMENT-DOUBLE-CLICK"),
        documentoId: document.id,
      };

      const responses = await Promise.all([
        firstManager.post(path).send(body),
        secondManager.post(path).send(body),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      const conflict = responses.find(({ status }) => status === 409);
      expect(contractCreateProblemSchema.parse(conflict?.body).codigo).toBe(
        "DOCUMENTO_JA_CONFIRMADO",
      );
      await expect(
        integrationDatabase().contrato.count({
          where: { documentoId: document.id },
        }),
      ).resolves.toBe(1);
    });

    it("returns 409 for a repeated number and preserves the original contract", async () => {
      const manager = await signInAsManager();
      const body = createBody("CT-EX-DUPLICATE");
      const created = await manager.post(path).send(body).expect(201);
      const original = contractDetailSchema.parse(created.body);

      const duplicate = await manager
        .post(path)
        .send({ ...body, arquivo: "different-file.pdf" })
        .expect(409)
        .expect("Content-Type", /application\/problem\+json/);

      expect(contractCreateProblemSchema.parse(duplicate.body)).toMatchObject({
        status: 409,
        codigo: "CONTRATO_JA_CADASTRADO",
      });
      const stored = await integrationDatabase().contrato.findMany({
        where: { numero: body.numero },
        select: { id: true, arquivo: true },
      });
      expect(stored).toEqual([{ id: original.id, arquivo: body.arquivo }]);
    });

    it("returns one 201 and one 409 for concurrent requests for a new number", async () => {
      const [firstManager, secondManager] = await Promise.all([
        signInAsManager(),
        signInAsManager(),
      ]);
      const body = createBody("CT-EX-RACE");

      const responses = await Promise.all([
        firstManager.post(path).send(body),
        secondManager.post(path).send(body),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      const created = responses.find(({ status }) => status === 201);
      const conflict = responses.find(({ status }) => status === 409);
      const detail = contractDetailSchema.parse(created?.body);
      expect(conflict?.headers["content-type"]).toMatch(
        /^application\/problem\+json\b/,
      );
      expect(contractCreateProblemSchema.parse(conflict?.body)).toMatchObject({
        status: 409,
        codigo: "CONTRATO_JA_CADASTRADO",
      });
      await expect(
        integrationDatabase().contrato.findMany({
          where: { numero: body.numero },
          select: { id: true },
        }),
      ).resolves.toEqual([{ id: detail.id }]);
    });
  });

  // E03: the signed-in manager marks a notice as handled, once.
  describe("notice handling", () => {
    afterEach(async () => {
      await database?.contrato.deleteMany({
        where: { numero: { in: [...apiNumbers] } },
      });
    });

    // A term ending in `endsIn` days with a 30-day notice period.
    async function contractEndingIn(
      numero: (typeof apiNumbers)[number],
      endsIn: number,
    ) {
      const today = businessDate(new Date());
      const manager = await signInAsManager();
      const created = await manager
        .post(path)
        .send({
          ...createBody(numero),
          inicio: addDays(today, -300),
          fim: addDays(today, endsIn),
          antecedenciaAvisoDias: 30,
        })
        .expect(201);
      return { manager, contract: contractDetailSchema.parse(created.body) };
    }

    it("stores the manager and the time, and lists who handled it", async () => {
      const { manager, contract } = await contractEndingIn("CT-EX-NOTICE", 40);
      expect(contract.situacao).toBe("AVISAR");
      const before = Date.now();

      const handled = await manager
        .post(`${path}/${contract.id}/aviso-tratado`)
        .expect(200);

      const detail = contractDetailSchema.parse(handled.body);
      expect(detail).toMatchObject({
        id: contract.id,
        situacao: "AVISAR",
        avisoTratadoPorNome: "Fernanda Cavalcanti",
      });
      expect(Date.parse(detail.avisoTratadoEm ?? "")).toBeGreaterThanOrEqual(
        before - 1000,
      );
      const stored = await integrationDatabase().contrato.findUniqueOrThrow({
        where: { id: contract.id },
        include: { avisoTratadoPor: true },
      });
      expect(stored.avisoTratadoPor?.email).toBe("fernanda@distrilux.test");
      expect(stored.avisoTratadoEm?.toISOString()).toBe(detail.avisoTratadoEm);

      const listed = contractListSchema.parse(
        (await manager.get(path).expect(200)).body,
      );
      expect(listed.contratos).toContainEqual(
        contractListItemSchema.strip().parse(detail),
      );
    });

    // Both requests may read before either writes, or one after the other;
    // either way only one handling is stored.
    it("answers one 200 and one 409 AVISO_JA_TRATADO to two requests at once", async () => {
      const { manager, contract } = await contractEndingIn(
        "CT-EX-NOTICE-RACE",
        40,
      );
      const handledPath = `${path}/${contract.id}/aviso-tratado`;

      const responses = await Promise.all([
        manager.post(handledPath),
        manager.post(handledPath),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      const conflict = responses.find(({ status }) => status === 409);
      expect(conflict?.body).toMatchObject({ codigo: "AVISO_JA_TRATADO" });
      const winner = responses.find(({ status }) => status === 200);
      const stored = await integrationDatabase().contrato.findUniqueOrThrow({
        where: { id: contract.id },
      });
      expect(stored.avisoTratadoEm?.toISOString()).toBe(
        (winner?.body as { avisoTratadoEm: string }).avisoTratadoEm,
      );
    });

    it("stores nothing over a notice handled after the read", async () => {
      const { contract } = await contractEndingIn("CT-EX-NOTICE", 40);
      const db = integrationDatabase();
      const first = await db.usuario.findUniqueOrThrow({
        where: { email: "fernanda@distrilux.test" },
      });
      const firstHandling = new Date("2026-12-01T12:00:00Z");
      await db.contrato.update({
        where: { id: contract.id },
        data: { avisoTratadoPorId: first.id, avisoTratadoEm: firstHandling },
      });
      const { PrismaContractsRepository } =
        await import("./contracts.repository.js");

      const handled = await new PrismaContractsRepository(db).markNoticeHandled(
        contract.id,
        {
          avisoTratadoPorId: first.id,
          avisoTratadoEm: new Date(),
        },
      );

      expect(handled).toBeNull();
      const stored = await db.contrato.findUniqueOrThrow({
        where: { id: contract.id },
      });
      expect(stored.avisoTratadoEm).toEqual(firstHandling);
    });

    it("returns 409 CONTRATO_SEM_AVISO for a contract in EM_DIA and stores nothing", async () => {
      const { manager, contract } = await contractEndingIn(
        "CT-EX-NO-NOTICE",
        200,
      );
      expect(contract.situacao).toBe("EM_DIA");

      const rejected = await manager
        .post(`${path}/${contract.id}/aviso-tratado`)
        .expect(409);

      expect(rejected.body).toMatchObject({ codigo: "CONTRATO_SEM_AVISO" });
      const stored = await integrationDatabase().contrato.findUniqueOrThrow({
        where: { id: contract.id },
      });
      expect(stored.avisoTratadoEm).toBeNull();
      expect(stored.avisoTratadoPorId).toBeNull();
    });
  });

  describe("development seed", () => {
    it("lists four seed contracts in deadline order with one in each status", async () => {
      const manager = await signInAsManager();
      const response = await manager.get(path).expect(200);
      const { contratos, resumo } = contractListSchema.parse(response.body);

      expect(contratos.map(({ numero }) => numero).sort()).toEqual(seedNumbers);
      expect(
        contratos
          .filter(({ cliente }) => cliente.codigoErp === "C9006")
          .map(({ situacao }) => situacao),
      ).toEqual(["VENCIDO"]);
      expect(
        contratos
          .filter(({ cliente }) => cliente.codigoErp === "C9002")
          .map(({ situacao }) => situacao)
          .sort(),
      ).toEqual(["AVISAR", "EM_DIA", "PRAZO_DE_AVISO_VENCIDO"]);
      const deadlines = contratos.map(({ dataLimiteAviso }) => dataLimiteAviso);
      expect(deadlines).toEqual(deadlines.toSorted());
      expect(resumo).toEqual(seedSummary);
    });

    it("lists only the expired contract when filtering by C9006", async () => {
      const expiredCustomer =
        await integrationDatabase().cliente.findUniqueOrThrow({
          where: { codigoErp: "C9006" },
        });
      expect(expiredCustomer).toMatchObject({
        razaoSocial: "Materiais Belo Jardim S.A.",
        cidade: "Recife",
        uf: "PE",
        segmento: "Revenda",
        status: "ATIVO",
        codigoVendedor: "Patrícia Lins",
      });
      expect(
        await integrationDatabase().contrato.count({
          where: { clienteId: clientId },
        }),
      ).toBe(0);
      const manager = await signInAsManager();
      const response = await manager
        .get(path)
        .query({ clienteId: expiredCustomer.id })
        .expect(200);
      const { contratos } = contractListSchema.parse(response.body);

      expect(contratos).toMatchObject([
        {
          cliente: { id: expiredCustomer.id, codigoErp: "C9006" },
          situacao: "VENCIDO",
        },
      ]);
    });

    it("lists one AVISAR contract for C9002 and keeps the unfiltered summary", async () => {
      const client = await integrationDatabase().cliente.findUniqueOrThrow({
        where: { codigoErp: "C9002" },
      });
      const manager = await signInAsManager();
      const response = await manager
        .get(path)
        .query({ clienteId: client.id, situacao: "AVISAR" })
        .expect(200);
      const { contratos, resumo } = contractListSchema.parse(response.body);

      expect(contratos).toMatchObject([
        { cliente: { id: client.id, codigoErp: "C9002" }, situacao: "AVISAR" },
      ]);
      expect(resumo).toEqual(seedSummary);
    });

    it("keeps the same four contracts and restores their statuses on a later seed date", async () => {
      const db = integrationDatabase();
      const original = await db.contrato.findMany({
        where: { numero: { in: seedNumbers } },
        orderBy: { numero: "asc" },
        select: {
          id: true,
          numero: true,
          inicio: true,
          fim: true,
          dataLimiteAviso: true,
        },
      });
      const daysSincePreviousSeed = 400;
      function previousSeedDate(date: Date): Date {
        const shifted = new Date(date.getTime());
        shifted.setUTCDate(shifted.getUTCDate() - daysSincePreviousSeed);
        return shifted;
      }
      await db.$transaction(
        original.map(({ id, inicio, fim, dataLimiteAviso }) =>
          db.contrato.update({
            where: { id },
            data: {
              inicio: previousSeedDate(inicio),
              fim: previousSeedDate(fim),
              dataLimiteAviso: previousSeedDate(dataLimiteAviso),
            },
          }),
        ),
      );

      runSeed();

      const manager = await signInAsManager();
      const response = await manager.get(path).expect(200);
      const { contratos, resumo } = contractListSchema.parse(response.body);
      const identities = contratos
        .map(({ id, numero }) => ({ id, numero }))
        .sort((a, b) => a.numero.localeCompare(b.numero));

      expect(identities.map(({ numero }) => numero)).toEqual(seedNumbers);
      expect(identities).toEqual(
        original.map(({ id, numero }) => ({ id, numero })),
      );
      expect(resumo).toEqual(seedSummary);
      expect(
        contratos
          .filter(({ cliente }) => cliente.codigoErp === "C9006")
          .map(({ numero, situacao }) => ({ numero, situacao })),
      ).toEqual([{ numero: "CT-SEED-04", situacao: "VENCIDO" }]);
      expect(
        contratos
          .filter(({ cliente }) => cliente.codigoErp === "C9002")
          .map(({ situacao }) => situacao)
          .sort(),
      ).toEqual(["AVISAR", "EM_DIA", "PRAZO_DE_AVISO_VENCIDO"]);
    });

    it("leaves the seed notices unhandled after a rerun", async () => {
      const db = integrationDatabase();
      const seeded = await db.contrato.findUniqueOrThrow({
        where: { numero: "CT-SEED-02" },
      });
      const manager = await signInAsManager();
      await manager.post(`${path}/${seeded.id}/aviso-tratado`).expect(200);

      runSeed();

      const detail = contractDetailSchema.parse(
        (await manager.get(`${path}/${seeded.id}`).expect(200)).body,
      );
      expect(detail).toMatchObject({
        avisoTratadoEm: null,
        avisoTratadoPorNome: null,
      });
    });
  });
});
