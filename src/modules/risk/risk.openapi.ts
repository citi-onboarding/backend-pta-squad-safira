import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  churnRiskContactProblemSchema,
  churnRiskListItemSchema,
  churnRiskListQuerySchema,
  churnRiskListSchema,
  riskIdSchema,
} from "./risk.schemas.js";

const session = { 401: { description: "No valid session" } };

openApiRegistry.registerPath({
  method: "get",
  path: "/clientes-em-risco",
  tags: ["Churn risk"],
  summary: "Clients at high and medium churn risk",
  description:
    "The ATIVO clients of the latest calculation in the ALTO and MEDIO bands (US-027), with revenue and last purchase from the receivables (RN-17, RN-18) and the contact deadline of the high band (question 20, provisional). The sales manager and the finance role see every portfolio; a salesperson sees only their own (RN-08).",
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
  summary: "Record that the salesperson contacted the client",
  description:
    "Sales manager only (US-027, criterion 3). Records the current time and the signed-in user on the client's current risk and returns the updated item. No body.",
  request: { params: riskIdSchema },
  responses: {
    200: {
      description: "The updated item",
      content: { "application/json": { schema: churnRiskListItemSchema } },
    },
    400: { description: "Malformed risk id" },
    ...session,
    403: { description: "Only the sales manager records a contact" },
    404: { description: "Risk not found" },
    409: {
      description:
        "CONTATO_JA_REGISTRADO: the risk already has a contact. RISCO_DESATUALIZADO: the risk is not an item of the current list (a risk that is not the client's most recent calculation, a risk outside the latest calculation, a BAIXO risk, or a risk of a client that is no longer ATIVO); read the list again. Nothing is recorded.",
      content: {
        "application/problem+json": { schema: churnRiskContactProblemSchema },
      },
    },
  },
});
