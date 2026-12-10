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
import { createDashboardRouter } from "./dashboard.router.js";
import {
  overdueClientListSchema,
  weeklySummarySchema,
} from "./dashboard.schemas.js";
import type { OverdueClientList, WeeklySummary } from "./dashboard.schemas.js";
import type { DashboardService } from "./dashboard.service.js";

const secret = "a-test-secret-that-is-long-enough-for-hs256";
const signedInUserId = "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b5c";

const summary: WeeklySummary = {
  semana: { inicio: "2026-11-23", fim: "2026-11-29" },
  vendasCentavos: 112_500,
  semanaAnterior: {
    inicio: "2026-11-16",
    fim: "2026-11-22",
    vendasCentavos: 100_000,
  },
  variacaoPercentual: 12.5,
  porVendedor: [
    {
      codigoVendedor: "Patrícia Lins",
      vendedorNome: "Patrícia Lins",
      vendasCentavos: 112_500,
    },
  ],
  porUf: [{ uf: "PE", vendasCentavos: 112_500 }],
  clientesEmAtraso: { quantidade: 1, vencidoCentavos: 30_000 },
  clientesEmRisco: { alto: 0, medio: 0, calculadoEm: null },
  ultimaSincronizacao: { titulosEm: "2026-11-30T13:05:00.000Z" },
};

const overdueList: OverdueClientList = {
  itens: [
    {
      cliente: {
        id: "6a1f3c2e-8b7d-4e5f-9a0b-1c2d3e4f5a6b",
        codigoErp: "C0116",
        razaoSocial: "Construtora Exemplo Ltda",
      },
      codigoVendedor: "Patrícia Lins",
      vendedorNome: "Patrícia Lins",
      vencidoCentavos: 30_000,
      maiorAtrasoDias: 22,
    },
  ],
};

function createTestApp(signedInRole: Papel = "GERENTE") {
  const dashboardService = {
    weeklySummary: vi.fn().mockResolvedValue(summary),
    overdueClients: vi.fn().mockResolvedValue(overdueList),
  };

  const app = express();
  app.use(cookieParser());
  app.use(
    "/painel",
    createDashboardRouter({
      dashboardService: dashboardService as unknown as DashboardService,
      authenticate: createAuthenticate({
        secret,
        secureCookie: false,
        findUserById: () =>
          Promise.resolve({
            id: signedInUserId,
            nome: "Fernanda",
            papel: signedInRole,
            ativo: true,
            codigoVendedor: signedInRole === "VENDEDOR" ? "V01" : null,
            codigosVendedor: signedInRole === "VENDEDOR" ? ["V01"] : [],
          }),
      }),
    }),
  );
  app.use(problemHandler);

  return { app, dashboardService };
}

async function sessionCookie(): Promise<string> {
  const token = await createSessionToken({ userId: signedInUserId, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

const paths = ["/painel/semana", "/painel/clientes-em-atraso"];

describe("access to the dashboard", () => {
  it.each(paths)("responds 401 to %s without a session", async (path) => {
    const { app } = createTestApp();

    await request(app).get(path).expect(401);
  });

  it.each(
    (["VENDEDOR", "ADMINISTRADOR"] as const).flatMap((role) =>
      paths.map((path) => [role, path] as const),
    ),
  )("responds 403 to the %s role on %s", async (role, path) => {
    const { app, dashboardService } = createTestApp(role);

    await request(app)
      .get(path)
      .set("Cookie", await sessionCookie())
      .expect(403);
    expect(dashboardService.weeklySummary).not.toHaveBeenCalled();
    expect(dashboardService.overdueClients).not.toHaveBeenCalled();
  });

  it.each(
    (["GERENTE", "FINANCEIRO"] as const).flatMap((role) =>
      paths.map((path) => [role, path] as const),
    ),
  )("answers the %s role on %s", async (role, path) => {
    const { app } = createTestApp(role);

    await request(app)
      .get(path)
      .set("Cookie", await sessionCookie())
      .expect(200);
  });
});

describe("GET /painel/semana", () => {
  it("passes the date to the service and responds with the summary", async () => {
    const { app, dashboardService } = createTestApp();

    const response = await request(app)
      .get("/painel/semana")
      .query({ data: "2026-11-26" })
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(dashboardService.weeklySummary).toHaveBeenCalledWith({
      data: "2026-11-26",
    });
    expect(weeklySummarySchema.parse(response.body)).toEqual(summary);
  });

  it("asks for the current week without a date", async () => {
    const { app, dashboardService } = createTestApp();

    await request(app)
      .get("/painel/semana")
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(dashboardService.weeklySummary).toHaveBeenCalledWith({});
  });

  it("asks for the current week with an empty date", async () => {
    const { app, dashboardService } = createTestApp();

    await request(app)
      .get("/painel/semana")
      .query({ data: "" })
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(dashboardService.weeklySummary).toHaveBeenCalledWith({});
  });

  it.each(["2026-02-30", "30/11/2026", "2026-11-26T00:00:00Z"])(
    "responds 400 to the date %j",
    async (data) => {
      const { app, dashboardService } = createTestApp();

      await request(app)
        .get("/painel/semana")
        .query({ data })
        .set("Cookie", await sessionCookie())
        .expect(400);
      expect(dashboardService.weeklySummary).not.toHaveBeenCalled();
    },
  );
});

describe("GET /painel/clientes-em-atraso", () => {
  it("trims a blank salesperson filter before the service", async () => {
    const { app, dashboardService } = createTestApp();

    await request(app)
      .get("/painel/clientes-em-atraso")
      .query({ vendedor: "   " })
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(dashboardService.overdueClients).toHaveBeenCalledWith({
      vendedor: "",
    });
  });

  it("passes the salesperson filter to the service and responds with the list", async () => {
    const { app, dashboardService } = createTestApp("FINANCEIRO");

    const response = await request(app)
      .get("/painel/clientes-em-atraso")
      .query({ vendedor: "Patrícia Lins" })
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(dashboardService.overdueClients).toHaveBeenCalledWith({
      vendedor: "Patrícia Lins",
    });
    expect(overdueClientListSchema.parse(response.body)).toEqual(overdueList);
  });

  it("refuses to respond with an overdue client without its salesperson code", async () => {
    const { app, dashboardService } = createTestApp();
    const withoutCode = Object.fromEntries(
      Object.entries(overdueList.itens[0] ?? {}).filter(
        ([key]) => key !== "codigoVendedor",
      ),
    );
    dashboardService.overdueClients.mockResolvedValueOnce({
      itens: [withoutCode],
    });

    const response = await request(app)
      .get("/painel/clientes-em-atraso")
      .set("Cookie", await sessionCookie());

    expect(response.status).not.toBe(200);
    expect(response.body).not.toHaveProperty("itens");
  });

  it("responds 400 to a salesperson code longer than 100 characters", async () => {
    const { app, dashboardService } = createTestApp();

    await request(app)
      .get("/painel/clientes-em-atraso")
      .query({ vendedor: "x".repeat(101) })
      .set("Cookie", await sessionCookie())
      .expect(400);
    expect(dashboardService.overdueClients).not.toHaveBeenCalled();
  });
});
