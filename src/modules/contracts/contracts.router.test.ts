import cookieParser from "cookie-parser";
import express from "express";
import { pinoHttp } from "pino-http";
import request from "supertest";
import type { Response } from "supertest";
import { describe, expect, it, vi } from "vitest";

import type { Papel } from "../../shared/database/generated/enums.js";
import { HttpProblem, problemHandler } from "../../shared/http/problem.js";
import {
  createAuthenticate,
  SESSION_COOKIE_NAME,
} from "../../shared/http/require-role.js";
import { createSessionToken } from "../../shared/security/session-token.js";
import { createContractsRouter } from "./contracts.router.js";
import {
  CONTRACT_NOTICE_PROBLEM_TYPES,
  CONTRACT_PROBLEM_TYPES,
  contractCreateProblemSchema,
  contractDetailSchema,
  contractListSchema,
  contractNoticeProblemSchema,
  contractProblemSchema,
} from "./contracts.schemas.js";
import type { ContractsService, CreateContract } from "./contracts.service.js";

const secret = "a-test-secret-that-is-long-enough-for-hs256";
const signedInUserId = "30000000-0000-4000-8000-000000000001";
const contractId = "10000000-0000-4000-8000-000000000001";
const client = {
  id: "20000000-0000-4000-8000-000000000002",
  codigoErp: "C9002",
  razaoSocial: "Revenda Exemplo ME",
};
const documentId = "40000000-0000-4000-8000-000000000001";
const requestId = "contracts-test-request";
const listPath = "/contratos";
const detailPath = `${listPath}/${contractId}`;
const handledPath = `${detailPath}/aviso-tratado`;

const createBody = {
  numero: "CT-EX-01",
  clienteId: client.id,
  inicio: "2026-10-01",
  fim: "2027-01-14",
  avisoPrevioDias: 30,
  antecedenciaAvisoDias: 30,
  renovacaoAutomatica: false,
  temAditivo: true,
  arquivo: "CT-EX-01.pdf",
} satisfies CreateContract;

const item = {
  id: contractId,
  numero: createBody.numero,
  cliente: client,
  inicio: createBody.inicio,
  fim: createBody.fim,
  avisoPrevioDias: createBody.avisoPrevioDias,
  antecedenciaAvisoDias: createBody.antecedenciaAvisoDias,
  renovacaoAutomatica: createBody.renovacaoAutomatica,
  temAditivo: createBody.temAditivo,
  dataLimiteAviso: "2026-12-15",
  situacao: "AVISAR",
  diasAteDataLimite: 10,
  avisoTratadoEm: null,
  avisoTratadoPorNome: null,
} as const;
const list = {
  contratos: [item],
  resumo: { emDia: 0, avisar: 1, prazoDeAvisoVencido: 0, vencido: 0 },
};
const detail = {
  ...item,
  prazoPagamentoDias: null,
  volumeMinimoCentavos: null,
  arquivo: createBody.arquivo,
  documentoId: null,
  criadoEm: "2026-10-01T15:00:00.000Z",
};

const handledDetail = {
  ...detail,
  avisoTratadoEm: "2026-12-10T13:00:00.000Z",
  avisoTratadoPorNome: "Test user",
};

function createTestApp(role: Papel = "GERENTE") {
  const contractsService = {
    list: vi.fn<ContractsService["list"]>().mockResolvedValue(list),
    getById: vi.fn<ContractsService["getById"]>().mockResolvedValue(detail),
    create: vi.fn<ContractsService["create"]>().mockResolvedValue(detail),
    markNoticeHandled: vi
      .fn<ContractsService["markNoticeHandled"]>()
      .mockResolvedValue(handledDetail),
  };
  const app = express();
  app.use(pinoHttp({ level: "silent", genReqId: () => requestId }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    listPath,
    createContractsRouter({
      contractsService,
      authenticate: createAuthenticate({
        secret,
        secureCookie: false,
        findUserById: () =>
          Promise.resolve({
            id: signedInUserId,
            nome: "Test user",
            papel: role,
            ativo: true,
            codigoVendedor: role === "VENDEDOR" ? "V01" : null,
            codigosVendedor: role === "VENDEDOR" ? ["V01"] : [],
          }),
      }),
    }),
  );
  app.use(problemHandler);
  return { app, contractsService };
}

async function sessionCookie() {
  const token = await createSessionToken({ userId: signedInUserId, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function expectProblem(response: Response, status: number) {
  expect(response.headers["content-type"]).toMatch(
    /^application\/problem\+json\b/,
  );
  expect(contractProblemSchema.parse(response.body)).toMatchObject({
    status,
    requestId,
  });
}

describe("access to contracts", () => {
  const operations = [
    ["get", listPath],
    ["get", detailPath],
    ["post", listPath],
    ["post", handledPath],
  ] as const;

  it.each(operations)(
    "responds 401 to %s %s without a session",
    async (method, path) => {
      const { app, contractsService } = createTestApp();

      const response = await request(app)[method](path).expect(401);

      expectProblem(response, 401);
      expect(contractsService.list).not.toHaveBeenCalled();
      expect(contractsService.getById).not.toHaveBeenCalled();
      expect(contractsService.create).not.toHaveBeenCalled();
      expect(contractsService.markNoticeHandled).not.toHaveBeenCalled();
    },
  );

  it.each(
    (["VENDEDOR", "FINANCEIRO", "ADMINISTRADOR"] as const).flatMap((role) =>
      operations.map(([method, path]) => [role, method, path] as const),
    ),
  )("responds 403 to %s on %s %s", async (role, method, path) => {
    const { app, contractsService } = createTestApp(role);
    const deniedRequest = request(app)[method](path);

    const response = await deniedRequest
      .set("Cookie", await sessionCookie())
      .expect(403);

    expectProblem(response, 403);
    expect(contractsService.list).not.toHaveBeenCalled();
    expect(contractsService.getById).not.toHaveBeenCalled();
    expect(contractsService.create).not.toHaveBeenCalled();
    expect(contractsService.markNoticeHandled).not.toHaveBeenCalled();
  });
});

describe("GET /contratos", () => {
  it("passes both filters to the service and returns the list and summary", async () => {
    const { app, contractsService } = createTestApp();
    const query = { situacao: "AVISAR", clienteId: client.id };

    const response = await request(app)
      .get(listPath)
      .query(query)
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(contractsService.list).toHaveBeenCalledWith(query);
    expect(contractListSchema.parse(response.body)).toEqual(list);
  });

  it.each([
    { situacao: "" },
    { situacao: "UNKNOWN" },
    { clienteId: "" },
    { clienteId: "not-a-uuid" },
    { page: "1" },
  ])("responds 400 to query %j", async (query) => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .get(listPath)
      .query(query)
      .set("Cookie", await sessionCookie())
      .expect(400);

    expectProblem(response, 400);
    expect(contractsService.list).not.toHaveBeenCalled();
  });
});

describe("GET /contratos/:id", () => {
  it("passes the UUID to the service and returns the full detail", async () => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .get(detailPath)
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(contractsService.getById).toHaveBeenCalledWith(contractId);
    expect(contractDetailSchema.parse(response.body)).toEqual(detail);
  });

  it("responds 400 to a malformed UUID", async () => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .get(`${listPath}/not-a-uuid`)
      .set("Cookie", await sessionCookie())
      .expect(400);

    expectProblem(response, 400);
    expect(contractsService.getById).not.toHaveBeenCalled();
  });

  it("responds 404 when there is no stored contract for the UUID", async () => {
    const { app, contractsService } = createTestApp();
    const problem = new HttpProblem(404, "Not Found", "Contract not found.");
    contractsService.getById.mockRejectedValueOnce(problem);

    const response = await request(app)
      .get(detailPath)
      .set("Cookie", await sessionCookie())
      .expect(404);

    expect(contractsService.getById).toHaveBeenCalledWith(contractId);
    expectProblem(response, 404);
    expect(response.body).toMatchObject({ detail: problem.message });
  });
});

describe("POST /contratos", () => {
  it("responds 201 with the detail format and nullable optional fields", async () => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .post(listPath)
      .set("Cookie", await sessionCookie())
      .send(createBody)
      .expect(201);

    expect(contractsService.create).toHaveBeenCalledWith(
      createBody,
      signedInUserId,
    );
    expect(contractDetailSchema.parse(response.body)).toEqual(detail);
  });

  it("accepts a same-day term and preserves zero and document values", async () => {
    const { app, contractsService } = createTestApp();
    const body = {
      ...createBody,
      inicio: createBody.fim,
      avisoPrevioDias: 0,
      prazoPagamentoDias: 0,
      volumeMinimoCentavos: 0,
      documentoId: documentId,
    };
    const expectedDetail = {
      ...detail,
      inicio: body.inicio,
      avisoPrevioDias: 0,
      dataLimiteAviso: body.fim,
      situacao: "EM_DIA",
      diasAteDataLimite: 40,
      prazoPagamentoDias: 0,
      volumeMinimoCentavos: 0,
      documentoId: documentId,
    } as const;
    contractsService.create.mockResolvedValueOnce(expectedDetail);

    const response = await request(app)
      .post(listPath)
      .set("Cookie", await sessionCookie())
      .send(body)
      .expect(201);

    expect(contractsService.create).toHaveBeenCalledWith(body, signedInUserId);
    expect(contractDetailSchema.parse(response.body)).toEqual(expectedDetail);
  });

  it("accepts a contract starting on 0001-01-01 from a sales manager", async () => {
    const { app, contractsService } = createTestApp();
    const body = { ...createBody, inicio: "0001-01-01" };
    contractsService.create.mockResolvedValueOnce({
      ...detail,
      inicio: body.inicio,
    });

    const response = await request(app)
      .post(listPath)
      .set("Cookie", await sessionCookie())
      .send(body)
      .expect(201);

    expect(contractsService.create).toHaveBeenCalledWith(body, signedInUserId);
    expect(contractDetailSchema.parse(response.body).inicio).toBe(body.inicio);
  });

  it("responds 400 with an error for inicio when a sales manager submits a year-zero start date", async () => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .post(listPath)
      .set("Cookie", await sessionCookie())
      .send({ ...createBody, inicio: "0000-12-31" })
      .expect(400);

    expectProblem(response, 400);
    expect(contractProblemSchema.parse(response.body).errors).toContainEqual(
      expect.objectContaining({ path: "inicio" }),
    );
    expect(contractsService.create).not.toHaveBeenCalled();
  });

  const invalidBodies = [
    ["server-derived deadline", { dataLimiteAviso: "2026-12-15" }],
    ["server-derived status", { situacao: "AVISAR" }],
    ["unknown field", { notes: "Example" }],
    ["impossible date", { inicio: "2026-02-30" }],
    ["date-time instead of date", { fim: "2027-01-14T00:00:00Z" }],
    [
      "unrepresentable deadline",
      { inicio: "0001-01-01", fim: "0001-01-01", avisoPrevioDias: 1 },
    ],
    ["empty number", { numero: "" }],
    ["surrounding whitespace", { numero: " CT-EX-01 " }],
    ["filename missing", { arquivo: "" }],
    ["filename has the wrong type", { arquivo: 12 }],
    ["filename with a slash", { arquivo: "folder/CT-EX-01.pdf" }],
    ["filename with a backslash", { arquivo: "folder\\CT-EX-01.pdf" }],
    ["malformed client ID", { clienteId: "not-a-uuid" }],
    ["malformed document ID", { documentoId: "not-a-uuid" }],
    ["missing automatic renewal", { renovacaoAutomatica: undefined }],
    ["invalid automatic renewal", { renovacaoAutomatica: "false" }],
    ["missing addendum flag", { temAditivo: undefined }],
    ["invalid addendum flag", { temAditivo: 1 }],
    ["notice period above maximum", { avisoPrevioDias: 3651 }],
    ["payment term above maximum", { prazoPagamentoDias: 2_147_483_648 }],
    ["minimum volume above maximum", { volumeMinimoCentavos: 2_147_483_648 }],
    ...[
      "avisoPrevioDias",
      "prazoPagamentoDias",
      "volumeMinimoCentavos",
    ].flatMap((field) =>
      [-1, 1.5, "30"].map(
        (value) =>
          [
            `invalid ${field} ${JSON.stringify(value)}`,
            { [field]: value },
          ] as const,
      ),
    ),
  ] as const;

  it.each(invalidBodies)("responds 400 for %s", async (_scenario, override) => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .post(listPath)
      .set("Cookie", await sessionCookie())
      .send({ ...createBody, ...override })
      .expect(400);

    expectProblem(response, 400);
    expect(contractsService.create).not.toHaveBeenCalled();
  });

  it("responds 400 with an error for fim and no problem code when the end precedes the start", async () => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .post(listPath)
      .set("Cookie", await sessionCookie())
      .send({ ...createBody, fim: "2026-09-30" })
      .expect(400);

    expectProblem(response, 400);
    expect(contractProblemSchema.parse(response.body).errors).toContainEqual(
      expect.objectContaining({ path: "fim" }),
    );
    expect(response.body).not.toHaveProperty("codigo");
    expect(contractsService.create).not.toHaveBeenCalled();
  });

  it.each([
    ["duplicate number", 409, "Conflict", "CONTRATO_JA_CADASTRADO", createBody],
    [
      "missing client",
      422,
      "Unprocessable Entity",
      "CLIENTE_NAO_ENCONTRADO",
      { ...createBody, clienteId: "20000000-0000-4000-8000-000000000003" },
    ],
    [
      "missing document",
      422,
      "Unprocessable Entity",
      "DOCUMENTO_NAO_ENCONTRADO",
      { ...createBody, documentoId: documentId },
    ],
    [
      "document already confirmed",
      409,
      "Conflict",
      "DOCUMENTO_JA_CONFIRMADO",
      { ...createBody, documentoId: documentId },
    ],
    [
      "document of another type or state",
      422,
      "Unprocessable Entity",
      "DOCUMENTO_INVALIDO",
      { ...createBody, documentoId: documentId },
    ],
  ] as const)(
    "responds %s with the service problem",
    async (scenario, status, title, codigo, body) => {
      const { app, contractsService } = createTestApp();
      const type = CONTRACT_PROBLEM_TYPES[codigo];
      const problem = new HttpProblem(status, title, scenario, type, {
        codigo,
      });
      contractsService.create.mockRejectedValueOnce(problem);

      const response = await request(app)
        .post(listPath)
        .set("Cookie", await sessionCookie())
        .send(body)
        .expect(status);

      expect(contractsService.create).toHaveBeenCalledWith(
        body,
        signedInUserId,
      );
      expectProblem(response, status);
      expect(contractCreateProblemSchema.parse(response.body)).toMatchObject({
        type,
        title,
        detail: scenario,
        codigo,
      });
    },
  );
});

// E03: the signed-in manager marks the notice as handled.
describe("POST /contratos/:id/aviso-tratado", () => {
  it("passes the UUID and the signed-in manager and returns the detail", async () => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .post(handledPath)
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(contractsService.markNoticeHandled).toHaveBeenCalledWith(
      contractId,
      signedInUserId,
    );
    expect(contractDetailSchema.parse(response.body)).toEqual(handledDetail);
  });

  it("accepts an empty JSON object", async () => {
    const { app } = createTestApp();

    await request(app)
      .post(handledPath)
      .set("Cookie", await sessionCookie())
      .send({})
      .expect(200);
  });

  it("responds 400 to a body with a field and stores nothing", async () => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .post(handledPath)
      .set("Cookie", await sessionCookie())
      .send({ avisoTratadoEm: "2026-01-01T00:00:00Z" })
      .expect(400);

    expectProblem(response, 400);
    expect(contractsService.markNoticeHandled).not.toHaveBeenCalled();
  });

  it("responds 400 to a body that is not JSON and stores nothing", async () => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .post(handledPath)
      .set("Cookie", await sessionCookie())
      .type("form")
      .send("avisoTratadoEm=2026-01-01")
      .expect(400);

    expectProblem(response, 400);
    expect(contractsService.markNoticeHandled).not.toHaveBeenCalled();
  });

  it("responds 400 to a malformed UUID", async () => {
    const { app, contractsService } = createTestApp();

    const response = await request(app)
      .post(`${listPath}/not-a-uuid/aviso-tratado`)
      .set("Cookie", await sessionCookie())
      .expect(400);

    expectProblem(response, 400);
    expect(contractsService.markNoticeHandled).not.toHaveBeenCalled();
  });

  it("responds 404 when the service finds no contract", async () => {
    const { app, contractsService } = createTestApp();
    contractsService.markNoticeHandled.mockRejectedValueOnce(
      new HttpProblem(404, "Not Found", "Contract not found."),
    );

    const response = await request(app)
      .post(handledPath)
      .set("Cookie", await sessionCookie())
      .expect(404);

    expectProblem(response, 404);
  });

  it.each(["AVISO_JA_TRATADO", "CONTRATO_SEM_AVISO"] as const)(
    "responds 409 %s with the notice problem",
    async (codigo) => {
      const { app, contractsService } = createTestApp();
      const type = CONTRACT_NOTICE_PROBLEM_TYPES[codigo];
      contractsService.markNoticeHandled.mockRejectedValueOnce(
        new HttpProblem(409, "Conflict", codigo, type, { codigo }),
      );

      const response = await request(app)
        .post(handledPath)
        .set("Cookie", await sessionCookie())
        .expect(409);

      expectProblem(response, 409);
      expect(contractNoticeProblemSchema.parse(response.body)).toMatchObject({
        type,
        codigo,
      });
    },
  );
});
