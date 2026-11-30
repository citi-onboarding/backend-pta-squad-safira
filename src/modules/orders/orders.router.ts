import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import type { OrdersService } from "./orders.service.js";
import "./orders.openapi.js";

interface OrdersRouterOptions {
  ordersService: OrdersService;
  authenticate: RequestHandler;
}

export function createOrdersRouter({
  ordersService: _ordersService,
  authenticate,
}: OrdersRouterOptions): ExpressRouter {
  const router = Router();
  router.use(authenticate);
  return router;
}
