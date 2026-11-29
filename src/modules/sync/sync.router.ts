import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import { HttpProblem } from "../../shared/http/problem.js";
import { requireRole } from "../../shared/http/require-role.js";
import { validate } from "../../shared/http/validate.js";
import {
  clienteCodeSchema,
  clienteSyncResultSchema,
  syncRunPageSchema,
  syncRunsQuerySchema,
  syncStatusSchema,
} from "./sync.schemas.js";
import {
  ClienteDataConflictError,
  ClienteNotFoundInErpError,
  SyncInProgressError,
} from "./sync.service.js";
import type { SyncService } from "./sync.service.js";
import "./sync.openapi.js";

interface SyncRouterOptions {
  syncService: SyncService;
  authenticate: RequestHandler;
}

function toProblem(error: unknown): unknown {
  if (error instanceof ClienteNotFoundInErpError) {
    return new HttpProblem(404, "Not Found", error.message);
  }
  if (
    error instanceof SyncInProgressError ||
    error instanceof ClienteDataConflictError
  ) {
    return new HttpProblem(409, "Conflict", error.message);
  }
  return error;
}

export function createSyncRouter({
  syncService,
  authenticate,
}: SyncRouterOptions): ExpressRouter {
  const router = Router();
  router.use(authenticate);

  router.get("/status", async (_request, response) => {
    const status = await syncService.status();
    const iso = (date: Date | null) => date?.toISOString() ?? null;
    response.json(
      syncStatusSchema.parse({
        ultimaSincronizacaoOk: iso(status.ultimaSincronizacaoOk),
        ultimoResultado: status.ultimoResultado,
        ultimaSincronizacaoOkPorTipo: {
          clientes: iso(status.ultimaSincronizacaoOkPorTipo.clientes),
          produtos: iso(status.ultimaSincronizacaoOkPorTipo.produtos),
          titulos: iso(status.ultimaSincronizacaoOkPorTipo.titulos),
        },
      }),
    );
  });

  router.get(
    "/registros",
    requireRole("ADMINISTRADOR"),
    async (request, response) => {
      // Parsed here, as in the client search (BACK-05): Express 5 does not let
      // a middleware replace request.query. An invalid page answers 400.
      const { pagina } = syncRunsQuerySchema.parse(request.query);
      const page = await syncService.listRuns(pagina);
      response.json(
        syncRunPageSchema.parse({
          ...page,
          itens: page.itens.map((item) => ({
            ...item,
            iniciouEm: item.iniciouEm.toISOString(),
          })),
        }),
      );
    },
  );

  router.post(
    "/clientes/:codigo",
    requireRole("ADMINISTRADOR"),
    validate({ params: clienteCodeSchema }),
    async (request, response) => {
      const { codigo } = clienteCodeSchema.parse(request.params);
      try {
        response.json(
          clienteSyncResultSchema.parse(await syncService.syncCliente(codigo)),
        );
      } catch (error) {
        throw toProblem(error);
      }
    },
  );

  return router;
}
