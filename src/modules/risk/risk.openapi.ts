import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  churnRiskContactProblemSchema,
  churnRiskListItemSchema,
  churnRiskListQuerySchema,
  churnRiskListSchema,
  recordContactBodySchema,
  riskIdSchema,
} from "./risk.schemas.js";

const session = { 401: { description: "No valid session" } };

openApiRegistry.registerPath({
  method: "get",
  path: "/clientes-em-risco",
  tags: ["Churn risk"],
  summary: "Clients at high and medium churn risk",
  description:
    "The ATIVO clients of the latest calculation in the ALTO and MEDIO bands (US-027), with revenue and last purchase from the receivables (RN-17, RN-18) and the contact deadline of the high band (question 20). The sales manager and the finance role see every portfolio; a salesperson sees only their own, plus the portfolios they cover as a vacation substitute (RN-08).",
  request: { query: churnRiskListQuerySchema },
  responses: {
    200: {
      description: "The list of the latest calculation",
      content: { "application/json": { schema: churnRiskListSchema } },
    },
    400: { description: "Invalid or unknown query parameter" },
    ...session,
    403: {
      description:
        "Administrator, a salesperson without a salesperson code, or a salesperson who sends a non-empty vendedor",
    },
  },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/clientes-em-risco/{riscoId}/contato",
  tags: ["Churn risk"],
  summary: "Record the contact attempt with a client at risk",
  description:
    "The salesperson records the attempt for a client of their own portfolio, plus the portfolios they cover as a vacation substitute, and the sales manager for any client (question 20). Records the outcome, the next action, the current time, and the signed-in user on the client's current risk and returns the updated item. The outcome CLIENTE_PERDIDO marks the client as lost (question 18).",
  request: {
    params: riskIdSchema,
    body: {
      required: true,
      content: { "application/json": { schema: recordContactBodySchema } },
    },
  },
  responses: {
    200: {
      description: "The updated item",
      content: { "application/json": { schema: churnRiskListItemSchema } },
    },
    400: { description: "Malformed risk id or invalid body" },
    ...session,
    403: {
      description:
        "Finance, administrator, or a salesperson without a salesperson code",
    },
    404: {
      description:
        "Risk not found, or a client of another portfolio for a salesperson",
    },
    409: {
      description:
        "CONTATO_JA_REGISTRADO: the risk already has a contact. RISCO_DESATUALIZADO: the risk is not an item of the current list (a risk that is not the client's most recent calculation, a risk outside the latest calculation, a BAIXO risk, or a risk of a client that is no longer ATIVO); read the list again. Nothing is recorded.",
      content: {
        "application/problem+json": { schema: churnRiskContactProblemSchema },
      },
    },
  },
});
