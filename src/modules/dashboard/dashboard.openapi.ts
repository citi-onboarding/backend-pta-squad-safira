import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  overdueClientListSchema,
  overdueClientsQuerySchema,
  weeklySummarySchema,
  weekQuerySchema,
} from "./dashboard.schemas.js";

const dashboardAccess = {
  401: { description: "No valid session" },
  403: {
    description:
      "Only the sales manager and the finance role see the dashboard (salesperson and administrator do not)",
  },
};

openApiRegistry.registerPath({
  method: "get",
  path: "/painel/semana",
  tags: ["Dashboard"],
  summary: "Weekly sales summary",
  description:
    "Sales (orders placed, question 16) of the Monday-to-Sunday week (America/Recife) against the previous week, by salesperson and by state, plus the overdue clients, the churn-risk counts, and the last receivables sync.",
  request: { query: weekQuerySchema },
  responses: {
    200: {
      description: "Weekly summary",
      content: { "application/json": { schema: weeklySummarySchema } },
    },
    400: { description: "Invalid date" },
    ...dashboardAccess,
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/painel/clientes-em-atraso",
  tags: ["Dashboard"],
  summary: "Clients with overdue receivables",
  description:
    "Clients with unpaid ERP receivables due before today (America/Recife), the same rule as the client profile, largest delay first (US-014).",
  request: { query: overdueClientsQuerySchema },
  responses: {
    200: {
      description: "Overdue clients",
      content: { "application/json": { schema: overdueClientListSchema } },
    },
    400: { description: "Invalid salesperson code" },
    ...dashboardAccess,
  },
});
