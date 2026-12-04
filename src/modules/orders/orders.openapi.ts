import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  ORDER_PAGE_SIZE,
  openDraftBodySchema,
  orderIdSchema,
  orderListQuerySchema,
  orderPageSchema,
  orderProblemSchema,
  orderSalespeopleSchema,
  orderSchema,
  setItemsBodySchema,
} from "./orders.schemas.js";

const orderContent = { "application/json": { schema: orderSchema } };

const problemContent = {
  "application/problem+json": { schema: orderProblemSchema },
};

const session = { 401: { description: "No valid session" } };

const notInPortfolio = {
  404: {
    description:
      "Client or order not found in the user's portfolio (the same answer as one that does not exist)",
  },
};

openApiRegistry.registerPath({
  method: "post",
  path: "/pedidos",
  tags: ["Orders"],
  summary: "Open an order draft for a client",
  description:
    "Checks in this order: a client outside the portfolio answers 404; a client that is not ATIVO answers 422; an existing RASCUNHO or BLOQUEADO_POR_CREDITO order of the same client and user answers 200; otherwise a new RASCUNHO answers 201.",
  request: {
    body: { content: { "application/json": { schema: openDraftBodySchema } } },
  },
  responses: {
    200: {
      description:
        "The user's open order for this client, in RASCUNHO or BLOQUEADO_POR_CREDITO",
      content: orderContent,
    },
    201: { description: "New draft", content: orderContent },
    400: { description: "Malformed body or client id" },
    ...session,
    403: {
      description:
        "The role cannot open orders (finance, administrator, or a salesperson without a salesperson code)",
    },
    ...notInPortfolio,
    422: {
      description:
        "The client is not ATIVO: codigo CLIENTE_BLOQUEADO or CLIENTE_INATIVO",
      content: problemContent,
    },
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/pedidos",
  tags: ["Orders"],
  summary: "List the orders the signed-in user can see",
  description: `Scope: a salesperson sees the orders of the clients in their own portfolio (RN-08), including orders the sales manager created for those clients; the sales manager and the finance role see every order. Filters combine. At most ${String(ORDER_PAGE_SIZE)} orders per page, newest first by creation time, ties by id ascending. A page past the last one answers 200 with no itens.`,
  request: { query: orderListQuerySchema },
  responses: {
    200: {
      description: "One page of matching orders",
      content: { "application/json": { schema: orderPageSchema } },
    },
    400: {
      description:
        "Invalid page, status, client search, client id, or salesperson code, or an unknown query parameter",
    },
    ...session,
    403: {
      description:
        "The role cannot read orders (administrator, on any call, or a salesperson without a salesperson code), or a salesperson sent the vendedor filter",
    },
  },
});

// Registered before /pedidos/{id} so "vendedores" is never read as an order id.
openApiRegistry.registerPath({
  method: "get",
  path: "/pedidos/vendedores",
  tags: ["Orders"],
  summary: "List the salespeople the order list can be filtered by",
  description:
    "For the sales manager and the finance role: the codigoVendedor to send as the vendedor filter of GET /pedidos, with the salesperson's name.",
  responses: {
    200: {
      description: "The salespeople",
      content: { "application/json": { schema: orderSalespeopleSchema } },
    },
    ...session,
    403: {
      description:
        "The role cannot filter orders by salesperson (salesperson or administrator)",
    },
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/pedidos/{id}",
  tags: ["Orders"],
  summary: "Get an order with its items, credit position, and history",
  request: { params: orderIdSchema },
  responses: {
    200: { description: "The order", content: orderContent },
    400: { description: "Malformed order id" },
    ...session,
    403: {
      description:
        "The role cannot read orders (administrator, or a salesperson without a salesperson code)",
    },
    ...notInPortfolio,
  },
});

openApiRegistry.registerPath({
  method: "put",
  path: "/pedidos/{id}/itens",
  tags: ["Orders"],
  summary: "Replace an order's items",
  description:
    "Sums lines of the same product, uses the product table price, and recomputes subtotals and the total. A BLOQUEADO_POR_CREDITO order goes back to RASCUNHO.",
  request: {
    params: orderIdSchema,
    body: { content: { "application/json": { schema: setItemsBodySchema } } },
  },
  responses: {
    200: { description: "The order with its new items", content: orderContent },
    400: {
      description:
        "Malformed order id or body (no item list, a line without a valid produtoId, or a quantity that is not a number)",
    },
    ...session,
    403: {
      description:
        "The role cannot change orders (finance, administrator, or a salesperson without a salesperson code)",
    },
    ...notInPortfolio,
    409: {
      description:
        "The order's status does not accept item changes (only RASCUNHO and BLOQUEADO_POR_CREDITO do): codigo STATUS_NAO_EDITAVEL",
      content: problemContent,
    },
    422: {
      description:
        "An order rule failed: QUANTIDADE_INVALIDA (a summed quantity is not a whole number from 1 to 9999), LIMITE_DE_ITENS (more than 50 lines after the sum), PRODUTO_INATIVO (an inactive product), PRODUTO_NAO_ENCONTRADO (a product that does not exist), or VALOR_ACIMA_DO_PERMITIDO (a subtotal or the order total above 2147483647 cents, the database limit). QUANTIDADE_INVALIDA, PRODUTO_INATIVO, and PRODUTO_NAO_ENCONTRADO carry the produtoId of the line; VALOR_ACIMA_DO_PERMITIDO carries it only when a line's subtotal is too large.",
      content: problemContent,
    },
  },
});
