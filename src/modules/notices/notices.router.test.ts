import cookieParser from "cookie-parser";
import express from "express";
import { pinoHttp } from "pino-http";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import type { Papel } from "../../shared/database/generated/enums.js";
import { problemHandler } from "../../shared/http/problem.js";
import {
  createAuthenticate,
  SESSION_COOKIE_NAME,
} from "../../shared/http/require-role.js";
import { createSessionToken } from "../../shared/security/session-token.js";
import { createNoticesRouter } from "./notices.router.js";
import { noticesSchema } from "./notices.schemas.js";
import type { NoticesService } from "./notices.service.js";

type Notices = Awaited<ReturnType<NoticesService["list"]>>;

const secret = "a-test-secret-that-is-long-enough-for-hs256";
const signedInUserId = "30000000-0000-4000-8000-000000000001";
const path = "/avisos";

const notices = {
  contratos: [
    {
      id: "10000000-0000-4000-8000-000000000001",
      numero: "CT-SEED-03",
      cliente: {
        id: "20000000-0000-4000-8000-000000000002",
        codigoErp: "C9002",
        razaoSocial: "Revenda Exemplo ME",
      },
      inicio: "2026-01-15",
      fim: "2027-01-04",
      avisoPrevioDias: 30,
      antecedenciaAvisoDias: 30,
      renovacaoAutomatica: true,
      temAditivo: false,
      dataLimiteAviso: "2026-12-05",
      situacao: "PRAZO_DE_AVISO_VENCIDO" as const,
      diasAteDataLimite: -5,
      avisoTratadoEm: null,
      avisoTratadoPorNome: null,
    },
  ],
  pedidos: [
    {
      id: "50000000-0000-4000-8000-000000000001",
      numero: 42,
      cliente: {
        id: "20000000-0000-4000-8000-000000000002",
        codigoErp: "C9002",
        razaoSocial: "Revenda Exemplo ME",
      },
      vendedor: {
        id: "30000000-0000-4000-8000-000000000002",
        nome: "Carlos Vendedor",
      },
      totalCentavos: 125_000,
      aguardandoDesde: "2026-12-04T18:00:00.000Z",
    },
  ],
} satisfies Notices;

function createTestApp(role: Papel = "GERENTE") {
  const noticesService = {
    list: vi.fn<NoticesService["list"]>().mockResolvedValue(notices),
  };
  const app = express();
  app.use(pinoHttp({ level: "silent" }));
  app.use(cookieParser());
  app.use(
    path,
    createNoticesRouter({
      noticesService,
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
  return { app, noticesService };
}

async function sessionCookie() {
  const token = await createSessionToken({ userId: signedInUserId, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe("GET /avisos", () => {
  it("returns the contract notices and the waiting orders to a sales manager", async () => {
    const { app, noticesService } = createTestApp();

    const response = await request(app)
      .get(path)
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(noticesService.list).toHaveBeenCalledOnce();
    expect(noticesSchema.parse(response.body)).toEqual(notices);
  });

  it("responds 400 to a query parameter", async () => {
    const { app, noticesService } = createTestApp();

    const response = await request(app)
      .get(`${path}?page=1`)
      .set("Cookie", await sessionCookie())
      .expect(400);

    expect(response.headers["content-type"]).toMatch(
      /^application\/problem\+json\b/,
    );
    expect(noticesService.list).not.toHaveBeenCalled();
  });

  it("responds 401 without a session", async () => {
    const { app, noticesService } = createTestApp();

    const response = await request(app).get(path).expect(401);

    expect(response.headers["content-type"]).toMatch(
      /^application\/problem\+json\b/,
    );
    expect(noticesService.list).not.toHaveBeenCalled();
  });

  it.each(["VENDEDOR", "FINANCEIRO", "ADMINISTRADOR"] as const)(
    "responds 403 to %s",
    async (role) => {
      const { app, noticesService } = createTestApp(role);

      const response = await request(app)
        .get(path)
        .set("Cookie", await sessionCookie())
        .expect(403);

      expect(response.headers["content-type"]).toMatch(
        /^application\/problem\+json\b/,
      );
      expect(noticesService.list).not.toHaveBeenCalled();
    },
  );
});
