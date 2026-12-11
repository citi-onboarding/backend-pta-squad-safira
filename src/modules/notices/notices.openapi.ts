import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  noticesProblemSchema,
  noticesQuerySchema,
  noticesSchema,
} from "./notices.schemas.js";

const problemContent = {
  "application/problem+json": { schema: noticesProblemSchema },
};

// E03: one list for the portal and the app.
openApiRegistry.registerPath({
  method: "get",
  path: "/avisos",
  tags: ["Notices"],
  summary: "Contract notices to handle and orders waiting for finance",
  description:
    "Contracts in AVISAR or PRAZO_DE_AVISO_VENCIDO whose notice is not handled (POST /contratos/{id}/aviso-tratado), with the same items and order as GET /contratos, and orders in AGUARDANDO_FINANCEIRO for more than one business day. An order leaves the list when finance decides; it is never marked as handled. The pending count is the length of both lists.",
  request: { query: noticesQuerySchema },
  responses: {
    200: {
      description: "Notices",
      content: { "application/json": { schema: noticesSchema } },
    },
    400: {
      description: "The route takes no query parameters",
      content: problemContent,
    },
    401: { description: "No valid session", content: problemContent },
    403: {
      description: "Only the sales manager sees the notices",
      content: problemContent,
    },
  },
});
