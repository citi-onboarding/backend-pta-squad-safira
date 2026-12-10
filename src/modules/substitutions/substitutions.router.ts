import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import type { SubstitutionsService } from "./substitutions.service.js";

export interface SubstitutionsRouterOptions {
  substitutionsService: SubstitutionsService;
  authenticate: RequestHandler;
}

export function createSubstitutionsRouter(
  _options: SubstitutionsRouterOptions,
): ExpressRouter {
  return Router();
}
