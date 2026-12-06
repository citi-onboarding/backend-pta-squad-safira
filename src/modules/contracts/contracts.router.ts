import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import type { ContractsService } from "./contracts.service.js";

interface ContractsRouterOptions {
  contractsService: Pick<ContractsService, "list" | "getById" | "create">;
  authenticate: RequestHandler;
}

export function createContractsRouter(
  _options: ContractsRouterOptions,
): ExpressRouter {
  const router = Router();
  const notImplemented: RequestHandler = () => {
    throw new Error("Not implemented");
  };

  router.get("/", notImplemented);
  router.get("/:id", notImplemented);
  router.post("/", notImplemented);

  return router;
}
