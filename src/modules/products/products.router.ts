import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import type { ProductsService } from "./products.service.js";
import "./products.openapi.js";

interface ProductsRouterOptions {
  productsService: ProductsService;
  authenticate: RequestHandler;
}

export function createProductsRouter({
  productsService: _productsService,
  authenticate,
}: ProductsRouterOptions): ExpressRouter {
  const router = Router();
  router.use(authenticate);
  return router;
}
