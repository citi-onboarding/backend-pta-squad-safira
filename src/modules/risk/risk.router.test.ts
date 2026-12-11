import cookieParser from "cookie-parser";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import type { Papel } from "../../shared/database/generated/enums.js";
import { problemHandler } from "../../shared/http/problem.js";
import {
  createAuthenticate,
  SESSION_COOKIE_NAME,
} from "../../shared/http/require-role.js";
import { createSessionToken } from "../../shared/security/session-token.js";
import { createRiskRouter } from "./risk.router.js";
import {
  churnRiskContactProblemSchema,
  churnRiskListItemSchema,
  churnRiskListSchema,
} from "./risk.schemas.js";
import type { RecordContactBody } from "./risk.schemas.js";
import type { ChurnRiskRecord, RiskForContact } from "./risk.service.js";
import { ChurnRiskService } from "./risk.service.js";

const secret = "a-test-secret-that-is-long-enough-for-hs256";
const signedInUserId = "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b5c";
const riscoId = "6a1f3c2e-8b7d-4e5f-9a0b-1c2d3e4f5a6b";
const calculadoEm = new Date("2026-12-07T09:00:00Z");

const alto: ChurnRiskRecord = {
  riscoId,
  calculadoEm,
  probabilidade: 0.82,
  faixa: "ALTO",
  motivoPrincipal: "Está há 75 dias sem comprar.",
  cliente: {
    id: "1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b",
    codigoErp: "C9001",
    razaoSocial: "Construtora Exemplo Ltda",
    segmento: "Construtora",
  },
  codigoVendedor: "Patrícia Lins",
  ultimaCompraEm: new Date("2026-09-23T00:00:00Z"),
  faturamento12MesesCentavos: 4_830_000,
  contato: null,
  inicioSequenciaAltoEm: calculadoEm,
};

const currentRisk: RiskForContact = {
  riscoId,
  clienteId: alto.cliente.id,
  calculadoEm,
  faixa: "ALTO",
  codigoVendedor: "Patrícia Lins",
  clienteAtivo: true,
  contatoRegistrado: false,
};

const contactBody = {
  resultado: "SEM_INTERESSE",
  proximaAcao: "Visitar a obra nova em janeiro.",
} as const;

// The real service over a stub repository, so the portfolio rules answer
// through the router with Problem Details.
function createTestApp(
  signedInRole: Papel = "GERENTE",
  {
    codigoVendedor = "Patrícia Lins",
    contactRisk = currentRisk,
    records = [alto],
  }: {
    codigoVendedor?: string | null;
    contactRisk?: RiskForContact | null;
    records?: ChurnRiskRecord[];
  } = {},
) {
  // The stub keeps what recordContact wrote, so the answer read afterwards
  // shows the contact the way the database would.
  let written: ChurnRiskRecord["contato"] = null;
  const repository = {
    latestCalculationAt: vi.fn(() => Promise.resolve(calculadoEm)),
    listLatest: vi.fn(() => Promise.resolve(records)),
    findSalespersonNames: vi.fn(() =>
      Promise.resolve(new Map([["Patrícia Lins", "Patrícia"]])),
    ),
    findRiskForContact: vi.fn(() => Promise.resolve(contactRisk)),
    findListItem: vi.fn(() => Promise.resolve({ ...alto, contato: written })),
    recordContact: vi.fn(
      (
        _riscoId: string,
        _userId: string,
        at: Date,
        _calculadoEm: Date,
        contato: RecordContactBody,
      ) => {
        written = { em: at, porNome: "Fernanda Cavalcanti", ...contato };
        return Promise.resolve(true);
      },
    ),
  };
  const riskService = new ChurnRiskService(
    repository,
    () => new Date("2026-12-09T15:00:00Z"),
  );

  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use(
    "/clientes-em-risco",
    createRiskRouter({
      riskService,
      authenticate: createAuthenticate({
        secret,
        secureCookie: false,
        findUserById: () =>
          Promise.resolve({
            id: signedInUserId,
            nome: "Fernanda Cavalcanti",
            papel: signedInRole,
            ativo: true,
            codigoVendedor: signedInRole === "VENDEDOR" ? codigoVendedor : null,
            codigosVendedor:
              signedInRole === "VENDEDOR" && codigoVendedor !== null
                ? [codigoVendedor]
                : [],
          }),
      }),
    }),
  );
  app.use(problemHandler);

  return { app, repository };
}

async function sessionCookie(): Promise<string> {
  const token = await createSessionToken({ userId: signedInUserId, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function expectProblem(response: request.Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers["content-type"]).toContain(
    "application/problem+json",
  );
  expect(response.body).toMatchObject({ status });
}

const contactPath = `/clientes-em-risco/${riscoId}/contato`;

describe("GET /clientes-em-risco", () => {
  it("responds 401 without a session", async () => {
    const { app } = createTestApp();

    expectProblem(await request(app).get("/clientes-em-risco"), 401);
  });

  it.each(["GERENTE", "FINANCEIRO", "VENDEDOR"] as const)(
    "answers the %s role with the list",
    async (role) => {
      const { app } = createTestApp(role);

      const response = await request(app)
        .get("/clientes-em-risco")
        .set("Cookie", await sessionCookie())
        .expect(200);

      expect(churnRiskListSchema.parse(response.body)).toMatchObject({
        calculadoEm: "2026-12-07T09:00:00.000Z",
        segmentos: ["Construtora"],
        itens: [{ riscoId, prazoContato: "2026-12-09" }],
      });
    },
  );

  it("responds 403 to the administrator", async () => {
    const { app, repository } = createTestApp("ADMINISTRADOR");

    const response = await request(app)
      .get("/clientes-em-risco")
      .set("Cookie", await sessionCookie());

    expectProblem(response, 403);
    expect(repository.listLatest).not.toHaveBeenCalled();
  });

  it("responds 403 to a salesperson without a salesperson code", async () => {
    const { app } = createTestApp("VENDEDOR", { codigoVendedor: null });

    const response = await request(app)
      .get("/clientes-em-risco")
      .set("Cookie", await sessionCookie());

    expectProblem(response, 403);
  });

  it("responds 403 to a salesperson who sends vendedor", async () => {
    const { app, repository } = createTestApp("VENDEDOR");

    const response = await request(app)
      .get("/clientes-em-risco")
      .query({ vendedor: "Juliana Freitas" })
      .set("Cookie", await sessionCookie());

    expectProblem(response, 403);
    expect(repository.listLatest).not.toHaveBeenCalled();
  });

  it("passes URL-encoded filters to the list", async () => {
    // Each other item matches only one of the two filters.
    const otherSegment: ChurnRiskRecord = {
      ...alto,
      riscoId: "7b2a4d3f-9c8e-4f60-8b1c-2d3e4f5a6b7c",
      cliente: {
        ...alto.cliente,
        id: "2c3d4e5f-6071-4829-9bac-1d2e3f4a5b6c",
        segmento: "Revenda",
      },
    };
    const otherSalesperson: ChurnRiskRecord = {
      ...alto,
      riscoId: "8c3b5e4a-0d9f-4a71-9c2d-3e4f5a6b7c8d",
      cliente: { ...alto.cliente, id: "3d4e5f60-7182-493a-8cbd-2e3f4a5b6c7d" },
      codigoVendedor: "Juliana Freitas",
    };
    const { app } = createTestApp("GERENTE", {
      records: [otherSegment, alto, otherSalesperson],
    });

    const response = await request(app)
      .get(
        "/clientes-em-risco?vendedor=Patr%C3%ADcia%20Lins&segmento=Construtora",
      )
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(
      churnRiskListSchema
        .parse(response.body)
        .itens.map((item) => item.riscoId),
    ).toEqual([riscoId]);
  });

  it("responds 400 to an unknown query parameter", async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .get("/clientes-em-risco")
      .query({ pagina: "2" })
      .set("Cookie", await sessionCookie());

    expectProblem(response, 400);
  });
});

describe("POST /clientes-em-risco/:riscoId/contato", () => {
  it("responds 401 without a session", async () => {
    const { app, repository } = createTestApp();

    expectProblem(await request(app).post(contactPath).send(contactBody), 401);
    expect(repository.recordContact).not.toHaveBeenCalled();
  });

  it.each(["FINANCEIRO", "ADMINISTRADOR"] as const)(
    "responds 403 to the %s role",
    async (role) => {
      const { app, repository } = createTestApp(role);

      const response = await request(app)
        .post(contactPath)
        .set("Cookie", await sessionCookie())
        .send(contactBody);

      expectProblem(response, 403);
      expect(repository.recordContact).not.toHaveBeenCalled();
    },
  );

  it("responds 400 to a malformed risk id", async () => {
    const { app, repository } = createTestApp();

    const response = await request(app)
      .post("/clientes-em-risco/not-a-uuid/contato")
      .set("Cookie", await sessionCookie())
      .send(contactBody);

    expectProblem(response, 400);
    expect(repository.findRiskForContact).not.toHaveBeenCalled();
  });

  it.each([
    ["without a body", {}],
    ["without the next action", { resultado: "SEM_INTERESSE" }],
    ["with a blank next action", { ...contactBody, proximaAcao: "   " }],
    ["with an unknown outcome", { ...contactBody, resultado: "TALVEZ" }],
    [
      "with a next action over 500 characters",
      { ...contactBody, proximaAcao: "a".repeat(501) },
    ],
  ])("responds 400 %s", async (_case, body) => {
    const { app, repository } = createTestApp();

    const response = await request(app)
      .post(contactPath)
      .set("Cookie", await sessionCookie())
      .send(body);

    expectProblem(response, 400);
    expect(repository.recordContact).not.toHaveBeenCalled();
  });

  it("lets a salesperson record the contact of their own client", async () => {
    const { app, repository } = createTestApp("VENDEDOR");

    await request(app)
      .post(contactPath)
      .set("Cookie", await sessionCookie())
      .send(contactBody)
      .expect(200);

    expect(repository.recordContact).toHaveBeenCalledOnce();
  });

  it("responds 404 to a salesperson for another portfolio's client", async () => {
    const { app, repository } = createTestApp("VENDEDOR", {
      codigoVendedor: "Ricardo Souza",
    });

    const response = await request(app)
      .post(contactPath)
      .set("Cookie", await sessionCookie())
      .send(contactBody);

    expectProblem(response, 404);
    expect(repository.recordContact).not.toHaveBeenCalled();
  });

  it("records the contact and responds with the updated item", async () => {
    const { app, repository } = createTestApp();

    const response = await request(app)
      .post(contactPath)
      .set("Cookie", await sessionCookie())
      .send({
        ...contactBody,
        proximaAcao: "  Visitar a obra nova em janeiro. ",
      })
      .expect(200);

    expect(repository.recordContact).toHaveBeenCalledWith(
      riscoId,
      signedInUserId,
      new Date("2026-12-09T15:00:00Z"),
      calculadoEm,
      contactBody,
    );
    expect(churnRiskListItemSchema.parse(response.body)).toMatchObject({
      riscoId,
      contato: {
        em: "2026-12-09T15:00:00.000Z",
        porNome: "Fernanda Cavalcanti",
        ...contactBody,
      },
      contatoAtrasado: false,
    });
  });

  it("responds 404 when the risk does not exist", async () => {
    const { app } = createTestApp("GERENTE", { contactRisk: null });

    const response = await request(app)
      .post(contactPath)
      .set("Cookie", await sessionCookie())
      .send(contactBody);

    expectProblem(response, 404);
  });

  it("responds 409 with the code in Problem Details", async () => {
    const { app } = createTestApp("GERENTE", {
      contactRisk: { ...currentRisk, contatoRegistrado: true },
    });

    const response = await request(app)
      .post(contactPath)
      .set("Cookie", await sessionCookie())
      .send(contactBody);

    expectProblem(response, 409);
    // The request id comes from the app's logger, which this test app does
    // not mount; the integration tests parse the whole Problem Details.
    expect(
      churnRiskContactProblemSchema
        .omit({ requestId: true })
        .parse(response.body).codigo,
    ).toBe("CONTATO_JA_REGISTRADO");
  });
});
