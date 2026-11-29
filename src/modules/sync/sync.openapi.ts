import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  clienteCodeSchema,
  clienteSyncResultSchema,
  syncRunPageSchema,
  syncRunsQuerySchema,
  syncStatusSchema,
} from "./sync.schemas.js";

openApiRegistry.registerPath({
  method: "get",
  path: "/sync/status",
  tags: ["Sync"],
  summary: "Get the last successful ERP synchronization and the latest result",
  responses: {
    200: {
      description: "Synchronization status",
      content: { "application/json": { schema: syncStatusSchema } },
    },
    401: { description: "No valid session" },
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/sync/registros",
  tags: ["Sync"],
  summary:
    "List the scheduled ERP synchronization cycles, newest first, 20 per page",
  request: { query: syncRunsQuerySchema },
  responses: {
    200: {
      description: "One page of cycles",
      content: { "application/json": { schema: syncRunPageSchema } },
    },
    400: { description: "Invalid page" },
    401: { description: "No valid session" },
    403: { description: "Only the Administrator role may list the runs" },
  },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/sync/clientes/{codigo}",
  tags: ["Sync"],
  summary: "Synchronize one client from the ERP now",
  request: { params: clienteCodeSchema },
  responses: {
    200: {
      description: "Client synchronized",
      content: { "application/json": { schema: clienteSyncResultSchema } },
    },
    400: { description: "Invalid client code" },
    401: { description: "No valid session" },
    403: { description: "Only the Administrator role may trigger it" },
    404: { description: "The ERP has no client with this code" },
    409: {
      description:
        "A synchronization is already in progress, the ERP reported a conflict, or the client's data conflicts with another client",
    },
    422: { description: "The ERP refused the request" },
    503: {
      description: "The ERP is unavailable or its usage limit was reached",
    },
  },
});
