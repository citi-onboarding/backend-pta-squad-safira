import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import { HttpProblem } from "../../shared/http/problem.js";
import { requireRole } from "../../shared/http/require-role.js";
import { validate } from "../../shared/http/validate.js";
import {
  createUserSchema,
  resetPasswordSchema,
  updateUserSchema,
  USER_PROBLEM_TYPES,
  userIdSchema,
  userListSchema,
  userSchema,
} from "./users.schemas.js";
import type { UserProblemCode } from "./users.schemas.js";
import {
  LastAdministratorError,
  SalespersonCodeRequiredError,
  UnknownSalespersonError,
  UserConflictError,
} from "./users.service.js";
import type { UsersService } from "./users.service.js";
import "./users.openapi.js";

interface UsersRouterOptions {
  usersService: UsersService;
  authenticate: RequestHandler;
}

function userNotFound(): HttpProblem {
  return new HttpProblem(404, "Not Found", "User not found.");
}

function codedUserProblem(
  status: 400 | 409 | 422,
  title: string,
  detail: string,
  codigo: UserProblemCode,
): HttpProblem {
  return new HttpProblem(status, title, detail, USER_PROBLEM_TYPES[codigo], {
    codigo,
  });
}

function toProblem(error: unknown): unknown {
  if (error instanceof SalespersonCodeRequiredError) {
    return codedUserProblem(
      400,
      "Bad Request",
      error.message,
      "VENDEDOR_SEM_CODIGO",
    );
  }
  if (error instanceof UserConflictError) {
    const codigo =
      error.field === "email" ? "EMAIL_JA_CADASTRADO" : "VENDEDOR_JA_LIGADO";
    return codedUserProblem(409, "Conflict", error.message, codigo);
  }
  if (error instanceof LastAdministratorError) {
    return codedUserProblem(
      409,
      "Conflict",
      error.message,
      "ULTIMO_ADMINISTRADOR",
    );
  }
  if (error instanceof UnknownSalespersonError) {
    return codedUserProblem(
      422,
      "Unprocessable Content",
      error.message,
      "VENDEDOR_DESCONHECIDO",
    );
  }
  return error;
}

export function createUsersRouter({
  usersService,
  authenticate,
}: UsersRouterOptions): ExpressRouter {
  const router = Router();
  router.use(authenticate, requireRole("ADMINISTRADOR"));

  router.get("/", async (_request, response) => {
    response.json(userListSchema.parse(await usersService.list()));
  });

  router.get("/vendedores-erp", async (_request, response) => {
    response.json(await usersService.listErpSalespeople());
  });

  router.post(
    "/",
    validate({ body: createUserSchema }),
    async (request, response) => {
      const input = createUserSchema.parse(request.body);
      try {
        const user = await usersService.create(input);
        response
          .location(`/users/${user.id}`)
          .status(201)
          .json(userSchema.parse(user));
      } catch (error) {
        throw toProblem(error);
      }
    },
  );

  router.patch(
    "/:id",
    validate({ params: userIdSchema, body: updateUserSchema }),
    async (request, response) => {
      const { id } = userIdSchema.parse(request.params);
      const changes = updateUserSchema.parse(request.body);
      let user;
      try {
        user = await usersService.update(id, changes);
      } catch (error) {
        throw toProblem(error);
      }
      if (user === null) {
        throw userNotFound();
      }
      response.json(userSchema.parse(user));
    },
  );

  router.post(
    "/:id/redefinir-senha",
    validate({ params: userIdSchema, body: resetPasswordSchema }),
    async (request, response) => {
      const { id } = userIdSchema.parse(request.params);
      const { senha } = resetPasswordSchema.parse(request.body);
      if (!(await usersService.resetPassword(id, senha))) {
        throw userNotFound();
      }
      response.status(204).send();
    },
  );

  return router;
}
