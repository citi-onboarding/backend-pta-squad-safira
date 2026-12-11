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
  markNoticeHandledBodySchema,
} from "./contracts.schemas.js";
import type { ContractsService } from "./contracts.service.js";
import "./contracts.openapi.js";

// The manager who saves the contract confirms its document (IA-04) and the
// one who handles a notice is recorded (E03).
function signedInManagerId(request: Request): string {
  if (request.user === undefined) {
    throw new HttpProblem(401, "Unauthorized", "A valid session is required.");
  }
  return request.user.id;
}

// A request carries a body when it declares a length or a chunked transfer.
function hasBody(request: Request): boolean {
  return (
    request.headers["transfer-encoding"] !== undefined ||
    Number(request.headers["content-length"] ?? 0) > 0
  );
}

interface ContractsRouterOptions {
  contractsService: Pick<
    ContractsService,
    "list" | "getById" | "create" | "markNoticeHandled"
  >;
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

  // E03: the signed-in manager handles the notice; the body is empty.
  router.post("/:id/aviso-tratado", async (request, response) => {
    const { id } = contractIdSchema.parse(request.params);
    // Only JSON is parsed, so a body of another type would skip the check.
    if (hasBody(request) && !request.is("application/json")) {
      throw new HttpProblem(400, "Bad Request", "The body must be JSON.");
    }
    markNoticeHandledBodySchema.parse(request.body ?? {});
    const detail = await contractsService.markNoticeHandled(
      id,
      signedInManagerId(request),
    );
    response.json(contractDetailSchema.parse(detail));
  });

  return router;
}
