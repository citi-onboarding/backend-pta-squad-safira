import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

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
    const detail = await contractsService.create(input);
    response.status(201).json(contractDetailSchema.parse(detail));
  });

  return router;
}
