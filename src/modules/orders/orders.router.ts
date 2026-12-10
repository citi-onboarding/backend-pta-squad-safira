import { Router } from "express";
import type { Request, RequestHandler, Router as ExpressRouter } from "express";

import { HttpProblem } from "../../shared/http/problem.js";
import {
  clientPortfolioFilter,
  requireRole,
} from "../../shared/http/require-role.js";
import {
  ORDER_PROBLEM_TYPES,
  openDraftBodySchema,
  orderIdSchema,
  orderListQuerySchema,
  orderPageSchema,
  orderSalespeopleSchema,
  orderSchema,
  orderSubmittedSchema,
  setItemsBodySchema,
  submitOrderBodySchema,
} from "./orders.schemas.js";
import {
  OrderListForbiddenError,
  OrderNotFoundError,
  OrderRuleError,
} from "./orders.service.js";
import type { OrdersService, OrderUser } from "./orders.service.js";
import "./orders.openapi.js";

interface OrdersRouterOptions {
  ordersService: OrdersService;
  authenticate: RequestHandler;
}

// Salespeople and the sales manager build orders; finance only reads them.
const writers = requireRole("VENDEDOR", "GERENTE");
const readers = requireRole("VENDEDOR", "GERENTE", "FINANCEIRO");
// Only the roles that see every portfolio choose a salesperson (RN-08).
const everyPortfolio = requireRole("GERENTE", "FINANCEIRO");

// The portfolio always comes from the signed-in user (RN-08). A salesperson
// without a salesperson code has no portfolio, as in the client search.
function orderUser(request: Request): OrderUser {
  const user = request.user;
  if (user === undefined || clientPortfolioFilter(user) === null) {
    throw new HttpProblem(
      403,
      "Forbidden",
      "Your role does not give access to orders.",
    );
  }
  return {
    id: user.id,
    papel: user.papel,
    codigosVendedor: user.codigosVendedor,
  };
}

// Rules answer 422 and a closed status 409, each with its code, so the web
// client shows the prototype's text without reading the detail.
function toProblem(error: unknown): unknown {
  if (error instanceof OrderListForbiddenError) {
    return new HttpProblem(403, "Forbidden", error.message);
  }
  if (error instanceof OrderNotFoundError) {
    return new HttpProblem(404, "Not Found", error.message);
  }
  if (error instanceof OrderRuleError) {
    const conflict = error.codigo === "STATUS_NAO_EDITAVEL";
    return new HttpProblem(
      conflict ? 409 : 422,
      conflict ? "Conflict" : "Unprocessable Content",
      error.message,
      ORDER_PROBLEM_TYPES[error.codigo],
      {
        codigo: error.codigo,
        ...(error.produtoId === undefined
          ? {}
          : { produtoId: error.produtoId }),
      },
    );
  }
  return error;
}

export function createOrdersRouter({
  ordersService,
  authenticate,
}: OrdersRouterOptions): ExpressRouter {
  const router = Router();
  router.use(authenticate);

  router.post("/", writers, async (request, response) => {
    const user = orderUser(request);
    const { clienteId, documentoId } = openDraftBodySchema.parse(request.body);
    try {
      const { order, created } =
        documentoId === undefined
          ? await ordersService.openDraft(user, clienteId)
          : await ordersService.openDraft(user, clienteId, documentoId);
      response.status(created ? 201 : 200).json(orderSchema.parse(order));
    } catch (error) {
      throw toProblem(error);
    }
  });

  router.get("/", readers, async (request, response) => {
    const user = orderUser(request);
    const query = orderListQuerySchema.parse(request.query);
    try {
      const page = await ordersService.listOrders(user, query);
      response.json(orderPageSchema.parse(page));
    } catch (error) {
      throw toProblem(error);
    }
  });

  // Before /:id, so "vendedores" is never read as an order id.
  router.get("/vendedores", everyPortfolio, async (_request, response) => {
    const salespeople = await ordersService.listSalespeople();
    response.json(orderSalespeopleSchema.parse(salespeople));
  });

  router.get("/:id", readers, async (request, response) => {
    const user = orderUser(request);
    const { id } = orderIdSchema.parse(request.params);
    try {
      response.json(orderSchema.parse(await ordersService.getOrder(user, id)));
    } catch (error) {
      throw toProblem(error);
    }
  });

  router.put("/:id/itens", writers, async (request, response) => {
    const user = orderUser(request);
    const { id } = orderIdSchema.parse(request.params);
    const body = setItemsBodySchema.parse(request.body);
    try {
      response.json(
        orderSchema.parse(await ordersService.setItems(user, id, body)),
      );
    } catch (error) {
      throw toProblem(error);
    }
  });

  router.post("/:id/enviar", writers, async (request, response) => {
    const user = orderUser(request);
    const { id } = orderIdSchema.parse(request.params);
    const body = submitOrderBodySchema.parse(request.body ?? {});
    try {
      response.json(
        orderSubmittedSchema.parse(
          await ordersService.submitOrder(user, id, body),
        ),
      );
    } catch (error) {
      throw toProblem(error);
    }
  });

  return router;
}
