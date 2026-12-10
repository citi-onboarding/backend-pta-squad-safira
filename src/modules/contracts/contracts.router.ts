import { Router } from "express";
import type { Request, RequestHandler, Router as ExpressRouter } from "express";

import { HttpProblem } from "../../shared/http/problem.js";
import { requireRole } from "../../shared/http/require-role.js";
import {
  contractDetailSchema,
  contractIdSchema,
  contractListSchema,
  contractsQuerySchema,
  createContractBodySchema,
} from "./contracts.schemas.js";
import type { ContractsService } from "./contracts.service.js";
import "./contracts.openapi.js";

// The manager who saves the contract confirms its document (IA-04).
function signedInManagerId(request: Request): string {
  if (request.user === undefined) {
    throw new HttpProblem(401, "Unauthorized", "A valid session is required.");
  }
  return request.user.id;
}

interface ContractsRouterOptions {
  contractsService: Pick<ContractsService, "list" | "getById" | "create">;
  authenticate: RequestHandler;
}

export function createContractsRouter({
  contractsService,
  authenticate,
}: ContractsRouterOptions): ExpressRouter {
  const router = Router();
  router.use(authenticate, requireRole("GERENTE"));

  router.get("/", async (request, response) => {
    const query = contractsQuerySchema.parse(request.query);
    const list = await contractsService.list(query);
    response.json(contractListSchema.parse(list));
  });

  router.get("/:id", async (request, response) => {
    const { id } = contractIdSchema.parse(request.params);
    const detail = await contractsService.getById(id);
    response.json(contractDetailSchema.parse(detail));
  });

  router.post("/", async (request, response) => {
    const input = createContractBodySchema.parse(request.body);
    const detail = await contractsService.create(
      input,
      signedInManagerId(request),
    );
    response.status(201).json(contractDetailSchema.parse(detail));
  });

  return router;
}
