import cookieParser from "cookie-parser";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import type { Papel } from "../../shared/database/generated/enums.js";
import {
  ErpIndisponivelError,
  ErpRecusouError,
} from "../../shared/erp/erp-client.service.js";
import { problemHandler } from "../../shared/http/problem.js";
import {
  createAuthenticate,
  SESSION_COOKIE_NAME,
} from "../../shared/http/require-role.js";
import { createSessionToken } from "../../shared/security/session-token.js";
import { createSyncRouter } from "./sync.router.js";
import type { SyncService } from "./sync.service.js";
import {
  ClienteDataConflictError,
  ClienteNotFoundInErpError,
  SyncInProgressError,
} from "./sync.service.js";

const secret = "a-test-secret-that-is-long-enough-for-hs256";
const userId = "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b5c";

function createTestApp(role: Papel = "ADMINISTRADOR") {
  const syncService = {
    status: vi.fn().mockResolvedValue({
      ultimaSincronizacaoOk: new Date("2026-11-27T10:03:00.000Z"),
      ultimoResultado: "SUCESSO",
      ultimaSincronizacaoOkPorTipo: {
        clientes: new Date("2026-11-27T10:05:00.000Z"),
        produtos: new Date("2026-11-27T10:03:00.000Z"),
        titulos: new Date("2026-11-27T10:07:00.000Z"),
      },
    }),
    listRuns: vi.fn().mockResolvedValue({
      itens: [
        {
          iniciouEm: new Date("2026-11-27T10:00:00.000Z"),
          tipo: "Incremental · carga completa de títulos",
          resultado: "SUCESSO",
          resultadoTexto: "OK",
          detalhe: "8 lidos · 2 alterados",
        },
      ],
      total: 21,
      pagina: 1,
      tamanhoPagina: 20,
    }),
    syncCliente: vi
      .fn()
      .mockResolvedValue({ codigo: "C001", status: "BLOQUEADO" }),
  };

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    "/sync",
    createSyncRouter({
      syncService: syncService as unknown as SyncService,
      authenticate: createAuthenticate({
        secret,
        secureCookie: false,
        findUserById: () =>
          Promise.resolve({
            id: userId,
            nome: "Pessoa",
            papel: role,
            ativo: true,
            codigoVendedor: role === "VENDEDOR" ? "V01" : null,
            codigosVendedor: role === "VENDEDOR" ? ["V01"] : [],
          }),
      }),
    }),
  );
  app.use(problemHandler);

  return { app, syncService };
}

async function sessionCookie(): Promise<string> {
  const token = await createSessionToken({ userId, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe("GET /sync/status", () => {
  it("responds 401 without a session", async () => {
    const { app } = createTestApp();

    await request(app).get("/sync/status").expect(401);
  });

  it("returns the status to any signed-in role", async () => {
    const { app } = createTestApp("VENDEDOR");

    const response = await request(app)
      .get("/sync/status")
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(response.body).toEqual({
      ultimaSincronizacaoOk: "2026-11-27T10:03:00.000Z",
      ultimoResultado: "SUCESSO",
      ultimaSincronizacaoOkPorTipo: {
        clientes: "2026-11-27T10:05:00.000Z",
        produtos: "2026-11-27T10:03:00.000Z",
        titulos: "2026-11-27T10:07:00.000Z",
      },
    });
  });

  it("returns nulls before any run", async () => {
    const { app, syncService } = createTestApp();
    syncService.status.mockResolvedValueOnce({
      ultimaSincronizacaoOk: null,
      ultimoResultado: null,
      ultimaSincronizacaoOkPorTipo: {
        clientes: null,
        produtos: null,
        titulos: null,
      },
    });

    const response = await request(app)
      .get("/sync/status")
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(response.body).toEqual({
      ultimaSincronizacaoOk: null,
      ultimoResultado: null,
      ultimaSincronizacaoOkPorTipo: {
        clientes: null,
        produtos: null,
        titulos: null,
      },
    });
  });
});

describe("GET /sync/registros", () => {
  it("lists the cycles to an administrator, first page by default", async () => {
    const { app, syncService } = createTestApp();

    const response = await request(app)
      .get("/sync/registros")
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(syncService.listRuns).toHaveBeenCalledWith(1);
    expect(response.body).toEqual({
      itens: [
        {
          iniciouEm: "2026-11-27T10:00:00.000Z",
          tipo: "Incremental · carga completa de títulos",
          resultado: "SUCESSO",
          resultadoTexto: "OK",
          detalhe: "8 lidos · 2 alterados",
        },
      ],
      total: 21,
      pagina: 1,
      tamanhoPagina: 20,
    });
  });

  it("asks for the requested page", async () => {
    const { app, syncService } = createTestApp();

    await request(app)
      .get("/sync/registros?pagina=2")
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(syncService.listRuns).toHaveBeenCalledWith(2);
  });

  it.each(["0", "-1", "abc", "1.5"])(
    "responds 400 for page %s",
    async (pagina) => {
      const { app, syncService } = createTestApp();

      await request(app)
        .get(`/sync/registros?pagina=${pagina}`)
        .set("Cookie", await sessionCookie())
        .expect(400);
      expect(syncService.listRuns).not.toHaveBeenCalled();
    },
  );

  it("responds 401 without a session", async () => {
    const { app } = createTestApp();

    await request(app).get("/sync/registros").expect(401);
  });

  it.each(["VENDEDOR", "GERENTE", "FINANCEIRO"] as const)(
    "responds 403 to %s",
    async (role) => {
      const { app, syncService } = createTestApp(role);

      await request(app)
        .get("/sync/registros")
        .set("Cookie", await sessionCookie())
        .expect(403);
      expect(syncService.listRuns).not.toHaveBeenCalled();
    },
  );
});

describe("POST /sync/clientes/:codigo", () => {
  it("lets an administrator synchronize one client", async () => {
    const { app, syncService } = createTestApp();

    const response = await request(app)
      .post("/sync/clientes/C001")
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(response.body).toEqual({ codigo: "C001", status: "BLOQUEADO" });
    expect(syncService.syncCliente).toHaveBeenCalledWith("C001");
  });

  it("responds 401 without a session", async () => {
    const { app } = createTestApp();

    await request(app).post("/sync/clientes/C001").expect(401);
  });

  it.each(["VENDEDOR", "GERENTE", "FINANCEIRO"] as const)(
    "responds 403 to the %s role and reads nothing from the ERP",
    async (role) => {
      const { app, syncService } = createTestApp(role);

      await request(app)
        .post("/sync/clientes/C001")
        .set("Cookie", await sessionCookie())
        .expect(403);
      expect(syncService.syncCliente).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "404 when the ERP no longer has the client",
      new ClienteNotFoundInErpError("C001"),
      404,
    ],
    ["409 when a scheduled run is in progress", new SyncInProgressError(), 409],
    [
      "409 when the client's data conflicts with another client",
      new ClienteDataConflictError("C001"),
      409,
    ],
    ["503 when the ERP is unavailable", new ErpIndisponivelError(), 503],
  ])("responds %s", async (_case, error, status) => {
    const { app, syncService } = createTestApp();
    syncService.syncCliente.mockRejectedValueOnce(error);

    const response = await request(app)
      .post("/sync/clientes/C001")
      .set("Cookie", await sessionCookie())
      .expect(status);

    expect(response.headers["content-type"]).toContain(
      "application/problem+json",
    );
  });

  it("responds 400 for a code longer than 40 characters", async () => {
    const { app, syncService } = createTestApp();

    await request(app)
      .post(`/sync/clientes/${"C".repeat(41)}`)
      .set("Cookie", await sessionCookie())
      .expect(400);
    expect(syncService.syncCliente).not.toHaveBeenCalled();
  });

  it("responds 422 when the ERP refuses the request for another reason", async () => {
    const { app, syncService } = createTestApp();
    syncService.syncCliente.mockRejectedValueOnce(
      new ErpRecusouError(400, "Código inválido."),
    );

    await request(app)
      .post("/sync/clientes/C001")
      .set("Cookie", await sessionCookie())
      .expect(422);
  });
});
