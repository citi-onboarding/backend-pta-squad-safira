import { Router } from "express";
import type { Request, RequestHandler, Router as ExpressRouter } from "express";

import { HttpProblem } from "../../shared/http/problem.js";
import { requireRole } from "../../shared/http/require-role.js";
import type { SessionUser } from "../../shared/http/require-role.js";
import {
  churnRiskListItemSchema,
  churnRiskListQuerySchema,
  churnRiskListSchema,
  recordContactBodySchema,
  riskIdSchema,
} from "./risk.schemas.js";
import type { ChurnRiskService } from "./risk.service.js";
import "./risk.openapi.js";

interface RiskRouterOptions {
  riskService: ChurnRiskService;
  authenticate: RequestHandler;
}

function sessionUser(request: Request): SessionUser {
  if (request.user === undefined) {
    throw new HttpProblem(401, "Unauthorized", "A valid session is required.");
  }
  return request.user;
}

export function createRiskRouter({
  riskService,
  authenticate,
}: RiskRouterOptions): ExpressRouter {
  const router = Router();
  // The service also refuses a salesperson without a code (RN-08).
  router.use(authenticate, requireRole("GERENTE", "FINANCEIRO", "VENDEDOR"));

  router.get("/", async (request, response) => {
    const query = churnRiskListQuerySchema.parse(request.query);
    const list = await riskService.list(sessionUser(request), query);
    response.json(churnRiskListSchema.parse(list));
  });

  // Question 20: the salesperson records the contact attempt, and the sales
  // manager may record it too; the service keeps each salesperson to their
  // own portfolio (RN-08).
  router.post(
    "/:riscoId/contato",
    requireRole("GERENTE", "VENDEDOR"),
    async (request, response) => {
      const { riscoId } = riskIdSchema.parse(request.params);
      const body = recordContactBodySchema.parse(request.body);
      const item = await riskService.recordContact(
        sessionUser(request),
        riscoId,
        body,
      );
      response.json(churnRiskListItemSchema.parse(item));
    },
  );

  return router;
}
