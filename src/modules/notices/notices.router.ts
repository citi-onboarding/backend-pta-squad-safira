import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import { requireRole } from "../../shared/http/require-role.js";
import { noticesQuerySchema, noticesSchema } from "./notices.schemas.js";
import type { NoticesService } from "./notices.service.js";
import "./notices.openapi.js";

interface NoticesRouterOptions {
  noticesService: Pick<NoticesService, "list">;
  authenticate: RequestHandler;
}

export function createNoticesRouter({
  noticesService,
  authenticate,
}: NoticesRouterOptions): ExpressRouter {
  const router = Router();
  // The notices belong to the sales manager (E03, PRD 4.2).
  router.use(authenticate, requireRole("GERENTE"));

  router.get("/", async (request, response) => {
    noticesQuerySchema.parse(request.query);
    const notices = await noticesService.list();
    response.json(noticesSchema.parse(notices));
  });

  return router;
}
