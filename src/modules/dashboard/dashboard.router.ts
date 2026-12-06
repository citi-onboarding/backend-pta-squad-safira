import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import { requireRole } from "../../shared/http/require-role.js";
import {
  overdueClientListSchema,
  overdueClientsQuerySchema,
  weeklySummarySchema,
  weekQuerySchema,
} from "./dashboard.schemas.js";
import type { DashboardService } from "./dashboard.service.js";
import "./dashboard.openapi.js";

interface DashboardRouterOptions {
  dashboardService: DashboardService;
  authenticate: RequestHandler;
}

export function createDashboardRouter({
  dashboardService,
  authenticate,
}: DashboardRouterOptions): ExpressRouter {
  const router = Router();
  // The dashboard belongs to the sales manager and finance (PRD 4.2).
  router.use(authenticate, requireRole("GERENTE", "FINANCEIRO"));

  router.get("/semana", async (request, response) => {
    const query = weekQuerySchema.parse(request.query);
    const summary = await dashboardService.weeklySummary(query);
    response.json(weeklySummarySchema.parse(summary));
  });

  router.get("/clientes-em-atraso", async (request, response) => {
    const query = overdueClientsQuerySchema.parse(request.query);
    const list = await dashboardService.overdueClients(query);
    response.json(overdueClientListSchema.parse(list));
  });

  return router;
}
