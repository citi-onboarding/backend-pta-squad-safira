import { Router } from "express";
import type { RequestHandler, Router as ExpressRouter } from "express";

import { requireRole } from "../../shared/http/require-role.js";
import {
  productPageSchema,
  productSearchQuerySchema,
} from "./products.schemas.js";
import type { ProductsService } from "./products.service.js";
import "./products.openapi.js";

interface ProductsRouterOptions {
  productsService: ProductsService;
  authenticate: RequestHandler;
}

export function createProductsRouter({
  productsService,
  authenticate,
}: ProductsRouterOptions): ExpressRouter {
  const router = Router();
  // Products are searched to build orders: salespeople and the sales manager.
  router.use(authenticate, requireRole("VENDEDOR", "GERENTE"));

  router.get("/", async (request, response) => {
    // Express 5 does not let a middleware replace request.query, so the
    // query is parsed here, as in the client search.
    const query = productSearchQuerySchema.parse(request.query);
    response.json(productPageSchema.parse(await productsService.search(query)));
  });

  return router;
}
