import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import { HttpProblem } from "../../shared/http/problem.js";
import { requireRole } from "../../shared/http/require-role.js";
import {
  createSubstitutionBodySchema,
  substitutionIdSchema,
  substitutionListSchema,
  SUBSTITUTION_PROBLEM_TYPES,
  substitutionSalespeopleSchema,
  substitutionSchema,
} from "./substitutions.schemas.js";
import {
  SubstitutionNotFoundError,
  SubstitutionRuleError,
} from "./substitutions.service.js";
import type { SubstitutionsService } from "./substitutions.service.js";
import "./substitutions.openapi.js";

interface SubstitutionsRouterOptions {
  substitutionsService: SubstitutionsService;
  authenticate: RequestHandler;
}

function toProblem(error: unknown): unknown {
  if (error instanceof SubstitutionNotFoundError) {
    return new HttpProblem(404, "Not Found", error.message);
  }
  if (error instanceof SubstitutionRuleError) {
    const conflict =
      error.codigo === "SUBSTITUICAO_SOBREPOSTA" ||
      error.codigo === "SUBSTITUICAO_ENCERRADA";
    return new HttpProblem(
      conflict ? 409 : 422,
      conflict ? "Conflict" : "Unprocessable Content",
      error.message,
      SUBSTITUTION_PROBLEM_TYPES[error.codigo],
      { codigo: error.codigo },
    );
  }
  return error;
}

export function createSubstitutionsRouter({
  substitutionsService,
  authenticate,
}: SubstitutionsRouterOptions): ExpressRouter {
  const router = Router();
  // Only the sales manager decides who sees another portfolio.
  router.use(authenticate, requireRole("GERENTE"));

  router.get("/", async (_request, response) => {
    const list = await substitutionsService.list();
    response.json(substitutionListSchema.parse(list));
  });

  router.get("/vendedores", async (_request, response) => {
    const salespeople = await substitutionsService.listSalespeople();
    response.json(substitutionSalespeopleSchema.parse(salespeople));
  });

  router.post("/", async (request, response) => {
    const body = createSubstitutionBodySchema.parse(request.body);
    const user = request.user;
    if (user === undefined) {
      throw new HttpProblem(
        401,
        "Unauthorized",
        "A valid session is required.",
      );
    }
    try {
      const created = await substitutionsService.create(user.id, body);
      response.status(201).json(substitutionSchema.parse(created));
    } catch (error) {
      throw toProblem(error);
    }
  });

  router.post("/:id/encerrar", async (request, response) => {
    const { id } = substitutionIdSchema.parse(request.params);
    try {
      await substitutionsService.end(id);
      response.status(204).send();
    } catch (error) {
      throw toProblem(error);
    }
  });

  return router;
}
