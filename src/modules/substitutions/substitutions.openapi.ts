import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  createSubstitutionBodySchema,
  substitutionIdSchema,
  substitutionListSchema,
  substitutionProblemSchema,
  substitutionSalespeopleSchema,
  substitutionSchema,
} from "./substitutions.schemas.js";

const access = {
  401: { description: "No valid session" },
  403: { description: "Only the sales manager manages substitutions" },
};

const problem = {
  "application/problem+json": { schema: substitutionProblemSchema },
};

openApiRegistry.registerPath({
  method: "get",
  path: "/substituicoes",
  tags: ["Substitutions"],
  summary: "Current and future vacation substitutions",
  description:
    "Substitutions that were not ended and whose last day is today (America/Recife) or later, by first day and then by the covered salesperson's name.",
  responses: {
    200: {
      description: "The substitutions",
      content: { "application/json": { schema: substitutionListSchema } },
    },
    ...access,
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/substituicoes/vendedores",
  tags: ["Substitutions"],
  summary: "Salespeople to choose from",
  description: "Active salespeople with a salesperson code, by name.",
  responses: {
    200: {
      description: "The salespeople",
      content: {
        "application/json": { schema: substitutionSalespeopleSchema },
      },
    },
    ...access,
  },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/substituicoes",
  tags: ["Substitutions"],
  summary: "Name a vacation substitute",
  description:
    "From inicio to fim, both included, the substitute sees and serves the clients of the covered salesperson's whole portfolio, who keeps their own access.",
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: createSubstitutionBodySchema },
      },
    },
  },
  responses: {
    201: {
      description: "The substitution",
      content: { "application/json": { schema: substitutionSchema } },
    },
    400: { description: "Invalid body" },
    ...access,
    409: {
      description:
        "SUBSTITUICAO_SOBREPOSTA: the covered salesperson already has a substitution, not ended, with a day in this period.",
      content: problem,
    },
    422: {
      description:
        "VENDEDOR_INVALIDO: one of the users is not an active salesperson with a code. MESMO_VENDEDOR: both are the same user. PERIODO_INVALIDO: fim before inicio, or inicio before today.",
      content: problem,
    },
  },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/substituicoes/{id}/encerrar",
  tags: ["Substitutions"],
  summary: "End a substitution",
  description:
    "The record is kept. The substitute loses the access on the next request.",
  request: { params: substitutionIdSchema },
  responses: {
    204: { description: "Ended" },
    400: { description: "Malformed substitution id" },
    ...access,
    404: { description: "Substitution not found" },
    409: {
      description:
        "SUBSTITUICAO_ENCERRADA: already ended, or its last day has passed.",
      content: problem,
    },
  },
});
