import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  USER_PROBLEM_STATUS,
  USER_VALIDATION_PROBLEM_TYPE,
  createUserSchema,
  erpSalespeopleSchema,
  resetPasswordSchema,
  updateUserSchema,
  userBadRequestSchema,
  userIdSchema,
  userListSchema,
  userProblemSchema,
  userSchema,
} from "./users.schemas.js";
import type { ErpSalesperson, UserProblemCode } from "./users.schemas.js";
import {
  LastAdministratorError,
  SalespersonCodeRequiredError,
  UnknownSalespersonError,
  UserConflictError,
} from "./users.service.js";

openApiRegistry.register("User", userSchema);

const adminOnly = {
  401: { description: "No valid session" },
  403: { description: "Only the Administrator role may manage users" },
};

const listExample = [
  { codigoVendedor: "Álvaro Nunes", usuario: null },
  {
    codigoVendedor: "Bruna Dias",
    usuario: {
      id: "10000000-0000-4000-8000-000000000001",
      nome: "Bruna",
      ativo: false,
      papel: "GERENTE",
    },
  },
] satisfies ErpSalesperson[];

const createInstance = "/users";
const updateInstance = "/users/10000000-0000-4000-8000-000000000001";
const problemDetails = {
  EMAIL_JA_CADASTRADO: {
    title: "Conflict",
    detail: new UserConflictError("email").message,
  },
  VENDEDOR_JA_LIGADO: {
    title: "Conflict",
    detail: new UserConflictError("codigoVendedor").message,
  },
  ULTIMO_ADMINISTRADOR: {
    title: "Conflict",
    detail: new LastAdministratorError().message,
  },
  VENDEDOR_DESCONHECIDO: {
    title: "Unprocessable Content",
    detail: new UnknownSalespersonError().message,
  },
  VENDEDOR_SEM_CODIGO: {
    title: "Bad Request",
    detail: new SalespersonCodeRequiredError().message,
  },
} as const satisfies Record<UserProblemCode, { title: string; detail: string }>;

function userProblemExample(instance: string, codigo: UserProblemCode) {
  const { status, type } = USER_PROBLEM_STATUS[codigo];
  return {
    value: {
      type,
      status,
      ...problemDetails[codigo],
      instance,
      requestId: "users-example-request",
      codigo,
    },
  };
}

function codedProblemResponse(
  description: string,
  instance: string,
  ...codes: UserProblemCode[]
) {
  return {
    description,
    content: {
      "application/problem+json": {
        schema: userProblemSchema,
        examples: Object.fromEntries(
          codes.map((codigo) => [codigo, userProblemExample(instance, codigo)]),
        ),
      },
    },
  };
}

function badRequestResponse(instance: string, path: string, message: string) {
  return {
    description:
      "Invalid request or a salesperson code that is missing or blank.",
    content: {
      "application/problem+json": {
        schema: userBadRequestSchema,
        examples: {
          validationError: {
            value: {
              type: USER_VALIDATION_PROBLEM_TYPE,
              title: "Validation Error",
              status: 400,
              detail: "The request did not satisfy the expected contract.",
              instance,
              requestId: "users-example-request",
              errors: [{ path, message }],
            },
          },
          salespersonCodeRequired: userProblemExample(
            instance,
            "VENDEDOR_SEM_CODIGO",
          ),
        },
      },
    },
  };
}

openApiRegistry.registerPath({
  method: "get",
  path: "/users",
  tags: ["Users"],
  summary: "List users",
  responses: {
    200: {
      description: "Users",
      content: { "application/json": { schema: userListSchema } },
    },
    ...adminOnly,
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/users/vendedores-erp",
  tags: ["Users"],
  summary: "List ERP salespeople",
  description:
    "Lists distinct salesperson names from synchronized clients in pt-BR alphabetical order and shows the user occupying each name.",
  responses: {
    200: {
      description: "ERP salesperson names and their occupants.",
      content: {
        "application/json": {
          schema: erpSalespeopleSchema,
          example: listExample,
        },
      },
    },
    ...adminOnly,
  },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/users",
  tags: ["Users"],
  summary: "Create a user",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: createUserSchema } },
    },
  },
  responses: {
    201: {
      description: "Created",
      content: { "application/json": { schema: userSchema } },
    },
    [USER_PROBLEM_STATUS.VENDEDOR_SEM_CODIGO.status]: badRequestResponse(
      createInstance,
      "email",
      "Invalid email address",
    ),
    [USER_PROBLEM_STATUS.EMAIL_JA_CADASTRADO.status]: codedProblemResponse(
      "Email or salesperson code already in use",
      createInstance,
      "EMAIL_JA_CADASTRADO",
      "VENDEDOR_JA_LIGADO",
    ),
    [USER_PROBLEM_STATUS.VENDEDOR_DESCONHECIDO.status]: codedProblemResponse(
      "No synchronized client has this salesperson",
      createInstance,
      "VENDEDOR_DESCONHECIDO",
    ),
    ...adminOnly,
  },
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/users/{id}",
  tags: ["Users"],
  summary: "Change a user's name, role, active flag, or salesperson code",
  request: {
    params: userIdSchema,
    body: {
      required: true,
      content: { "application/json": { schema: updateUserSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated user",
      content: { "application/json": { schema: userSchema } },
    },
    [USER_PROBLEM_STATUS.VENDEDOR_SEM_CODIGO.status]: badRequestResponse(
      updateInstance,
      "",
      "At least one property must be provided.",
    ),
    404: { description: "User not found" },
    [USER_PROBLEM_STATUS.VENDEDOR_JA_LIGADO.status]: codedProblemResponse(
      "Salesperson code already in use, or the last active administrator would be lost",
      updateInstance,
      "VENDEDOR_JA_LIGADO",
      "ULTIMO_ADMINISTRADOR",
    ),
    [USER_PROBLEM_STATUS.VENDEDOR_DESCONHECIDO.status]: codedProblemResponse(
      "No synchronized client has this salesperson",
      updateInstance,
      "VENDEDOR_DESCONHECIDO",
    ),
    ...adminOnly,
  },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/users/{id}/redefinir-senha",
  tags: ["Users"],
  summary: "Set a new password for a user",
  request: {
    params: userIdSchema,
    body: {
      required: true,
      content: { "application/json": { schema: resetPasswordSchema } },
    },
  },
  responses: {
    204: { description: "Password changed" },
    400: { description: "Invalid request" },
    404: { description: "User not found" },
    ...adminOnly,
  },
});
