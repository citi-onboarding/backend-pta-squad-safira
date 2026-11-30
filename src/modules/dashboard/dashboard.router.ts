import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import type { DashboardService } from "./dashboard.service.js";
import "./dashboard.openapi.js";

interface DashboardRouterOptions {
  dashboardService: DashboardService;
  authenticate: RequestHandler;
}

export function createDashboardRouter(
  _options: DashboardRouterOptions,
): ExpressRouter {
  return Router();
}
