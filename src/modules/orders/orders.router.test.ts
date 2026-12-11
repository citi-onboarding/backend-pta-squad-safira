import cookieParser from "cookie-parser";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import type { Papel } from "../../shared/database/generated/enums.js";
import { problemHandler } from "../../shared/http/problem.js";
import {
  createAuthenticate,
  SESSION_COOKIE_NAME,
} from "../../shared/http/require-role.js";
import { createSessionToken } from "../../shared/security/session-token.js";
import { createOrdersRouter } from "./orders.router.js";
import type { Order, OrderPage, OrderSalespeople } from "./orders.schemas.js";
import { orderPageSchema } from "./orders.schemas.js";
import type { OrdersService } from "./orders.service.js";
import {
  OrderListForbiddenError,
  OrderNotFoundError,
  OrderRuleError,
} from "./orders.service.js";

const secret = "a-test-secret-that-is-long-enough-for-hs256";
const signedInUserId = "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b01";
const orderId = "5c3d2e1f-0a9b-4c8d-8e7f-6a5b4c3d0001";
const clienteId = "6a1f3c2e-8b7d-4e5f-9a0b-1c2d3e4f0001";
const produtoId = "7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a0001";

const order: Order = {
  id: orderId,
  numero: 1,
  status: "RASCUNHO",
  cliente: {
    id: clienteId,
    contratoVencidoEm: null,
    codigoErp: "C9001",
    razaoSocial: "Construtora Exemplo Ltda",
    status: "ATIVO",
  },
  vendedor: { codigoVendedor: "Patrícia Lins", nome: "Patrícia" },
  criadoPor: { id: signedInUserId, nome: "Patrícia" },
  itens: [
    {
      produtoId,
      codigoErp: "P9001",
      descricao: "Cabo flexível 2,5 mm² 100 m",
      unidade: "rolo",
      quantidade: 2,
      precoUnitarioCentavos: 28_990,
      subtotalCentavos: 57_980,
    },
  ],
  totalCentavos: 57_980,
  numeroErp: null,
  credito: {
    limiteCreditoCentavos: 2_000_000,
    emAbertoCentavos: 0,
    vencidoCentavos: 0,
    pedidosNaoFaturadosCentavos: 0,
    limiteDisponivelCentavos: 2_000_000,
  },
  disponivelAposPedidoCentavos: 1_942_020,
  historico: [
    {
      de: null,
      para: "RASCUNHO",
      usuario: { id: signedInUserId, nome: "Patrícia" },
      motivo: null,
      em: "2026-11-30T15:00:00.000Z",
    },
  ],
  criadoEm: "2026-11-30T15:00:00.000Z",
  atualizadoEm: "2026-11-30T15:00:00.000Z",
};

const orderPage: OrderPage = {
  itens: [
    {
      id: orderId,
      numero: 1,
      cliente: {
        id: clienteId,
        codigoErp: "C9001",
        razaoSocial: "Construtora Exemplo Ltda",
      },
      vendedor: { codigoVendedor: "Patrícia Lins", nome: "Patrícia" },
      criadoEm: "2026-11-30T15:00:00.000Z",
      status: "RASCUNHO",
      numeroErp: null,
      totalCentavos: 57_980,
      criadoPor: { id: signedInUserId, nome: "Patrícia" },
    },
  ],
  total: 1,
  pagina: 1,
  tamanhoPagina: 25,
};

const salespeople: OrderSalespeople = [
  { codigoVendedor: "Juliana Freitas", nome: null },
  { codigoVendedor: "Patrícia Lins", nome: "Patrícia" },
];

function createTestApp(
  signedInRole: Papel = "VENDEDOR",
  codigoVendedor: string | null = "Patrícia Lins",
) {
  const ordersService = {
    openDraft: vi.fn().mockResolvedValue({ order, created: true }),
    getOrder: vi.fn().mockResolvedValue(order),
    setItems: vi.fn().mockResolvedValue(order),
    listOrders: vi.fn().mockResolvedValue(orderPage),
    listSalespeople: vi.fn().mockResolvedValue(salespeople),
  };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    "/pedidos",
    createOrdersRouter({
      ordersService: ordersService as unknown as OrdersService,
      authenticate: createAuthenticate({
        secret,
        secureCookie: false,
        findUserById: () =>
          Promise.resolve({
            id: signedInUserId,
            nome: "Patrícia",
            papel: signedInRole,
            ativo: true,
            codigoVendedor,
            codigosVendedor: codigoVendedor === null ? [] : [codigoVendedor],
          }),
      }),
    }),
  );
  app.use(problemHandler);
  return { app, ordersService };
}

async function sessionCookie(): Promise<string> {
  const token = await createSessionToken({ userId: signedInUserId, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

const validItems = { itens: [{ produtoId, quantidade: 2 }] };

const routes = {
  open: (app: express.Express) =>
    request(app).post("/pedidos").send({ clienteId }),
  read: (app: express.Express) => request(app).get(`/pedidos/${orderId}`),
  setItems: (app: express.Express) =>
    request(app).put(`/pedidos/${orderId}/itens`).send(validItems),
  list: (app: express.Express) => request(app).get("/pedidos"),
  salespeople: (app: express.Express) =>
    request(app).get("/pedidos/vendedores"),
};

describe("access to orders", () => {
  it.each(Object.keys(routes) as (keyof typeof routes)[])(
    "responds 401 to %s without a session",
    async (route) => {
      const { app } = createTestApp();

      await routes[route](app).expect(401);
    },
  );

  it.each([
    ["FINANCEIRO", "open"],
    ["FINANCEIRO", "setItems"],
    ["ADMINISTRADOR", "open"],
    ["ADMINISTRADOR", "setItems"],
    ["ADMINISTRADOR", "read"],
    ["ADMINISTRADOR", "list"],
    ["ADMINISTRADOR", "salespeople"],
  ] as [Papel, keyof typeof routes][])(
    "responds 403 to %s on %s",
    async (papel, route) => {
      const { app, ordersService } = createTestApp(papel, null);

      await routes[route](app)
        .set("Cookie", await sessionCookie())
        .expect(403);
      expect(ordersService.openDraft).not.toHaveBeenCalled();
      expect(ordersService.getOrder).not.toHaveBeenCalled();
      expect(ordersService.setItems).not.toHaveBeenCalled();
      expect(ordersService.listOrders).not.toHaveBeenCalled();
      expect(ordersService.listSalespeople).not.toHaveBeenCalled();
    },
  );

  it("lets finance read an order", async () => {
    const { app } = createTestApp("FINANCEIRO", null);

    const response = await routes
      .read(app)
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(response.body).toEqual(order);
  });

  it.each(Object.keys(routes) as (keyof typeof routes)[])(
    "responds 403 to a salesperson without a code on %s",
    async (route) => {
      const { app } = createTestApp("VENDEDOR", null);

      await routes[route](app)
        .set("Cookie", await sessionCookie())
        .expect(403);
    },
  );

  it.each(Object.keys(routes) as (keyof typeof routes)[])(
    "lets the sales manager use %s",
    async (route) => {
      const { app } = createTestApp("GERENTE", null);

      const response = await routes[route](app).set(
        "Cookie",
        await sessionCookie(),
      );

      expect(response.status).toBeLessThan(300);
    },
  );
});

describe("POST /pedidos", () => {
  it("responds 201 with a new draft", async () => {
    const { app, ordersService } = createTestApp();

    const response = await routes
      .open(app)
      .set("Cookie", await sessionCookie())
      .expect(201);

    expect(response.body).toEqual(order);
    expect(ordersService.openDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        id: signedInUserId,
        papel: "VENDEDOR",
        codigosVendedor: ["Patrícia Lins"],
      }),
      clienteId,
    );
  });

  it("responds 200 with the existing draft", async () => {
    const { app, ordersService } = createTestApp();
    ordersService.openDraft.mockResolvedValue({ order, created: false });

    await routes
      .open(app)
      .set("Cookie", await sessionCookie())
      .expect(200);
  });

  it("responds 404 for a client outside the portfolio", async () => {
    const { app, ordersService } = createTestApp();
    ordersService.openDraft.mockRejectedValue(new OrderNotFoundError("Client"));

    const response = await routes
      .open(app)
      .set("Cookie", await sessionCookie())
      .expect(404);

    expect(response.body).toMatchObject({ detail: "Client not found." });
  });

  it("responds 422 with the code of a blocked client", async () => {
    const { app, ordersService } = createTestApp();
    ordersService.openDraft.mockRejectedValue(
      new OrderRuleError(
        "CLIENTE_BLOQUEADO",
        "The client is blocked and cannot receive a new order.",
      ),
    );

    const response = await routes
      .open(app)
      .set("Cookie", await sessionCookie())
      .expect(422);

    expect(response.headers["content-type"]).toMatch(
      /application\/problem\+json/,
    );
    expect(response.body).toMatchObject({
      type: "https://distrilux.dev/problems/client-blocked",
      title: "Unprocessable Content",
      status: 422,
      detail: "The client is blocked and cannot receive a new order.",
      codigo: "CLIENTE_BLOQUEADO",
    });
    expect(response.body).not.toHaveProperty("produtoId");
  });

  it.each([{}, { clienteId: "abc" }, { clienteId, extra: 1 }])(
    "responds 400 to the body %o",
    async (body) => {
      const { app, ordersService } = createTestApp();

      await request(app)
        .post("/pedidos")
        .send(body)
        .set("Cookie", await sessionCookie())
        .expect(400);
      expect(ordersService.openDraft).not.toHaveBeenCalled();
    },
  );
});

describe("GET /pedidos/:id", () => {
  it("responds 404 for an order outside the portfolio", async () => {
    const { app, ordersService } = createTestApp();
    ordersService.getOrder.mockRejectedValue(new OrderNotFoundError("Order"));

    const response = await routes
      .read(app)
      .set("Cookie", await sessionCookie())
      .expect(404);

    expect(response.body).toMatchObject({ detail: "Order not found." });
  });

  it("responds 400 to a malformed id", async () => {
    const { app } = createTestApp();

    await request(app)
      .get("/pedidos/abc")
      .set("Cookie", await sessionCookie())
      .expect(400);
  });
});

describe("PUT /pedidos/:id/itens", () => {
  it("responds 200 with the order and passes only the line shape", async () => {
    const { app, ordersService } = createTestApp();

    const response = await request(app)
      .put(`/pedidos/${orderId}/itens`)
      .send({
        itens: [{ produtoId, quantidade: 2, precoUnitarioCentavos: 1 }],
      })
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(response.body).toEqual(order);
    expect(ordersService.setItems).toHaveBeenCalledWith(
      expect.objectContaining({ id: signedInUserId }),
      orderId,
      { itens: [{ produtoId, quantidade: 2 }] },
    );
  });

  it("responds 404 for an order outside the portfolio", async () => {
    const { app, ordersService } = createTestApp();
    ordersService.setItems.mockRejectedValue(new OrderNotFoundError("Order"));

    const response = await routes
      .setItems(app)
      .set("Cookie", await sessionCookie())
      .expect(404);

    expect(response.body).toMatchObject({ detail: "Order not found." });
  });

  it("responds 409 with STATUS_NAO_EDITAVEL", async () => {
    const { app, ordersService } = createTestApp();
    ordersService.setItems.mockRejectedValue(
      new OrderRuleError(
        "STATUS_NAO_EDITAVEL",
        "Only RASCUNHO and BLOQUEADO_POR_CREDITO orders accept item changes.",
      ),
    );

    const response = await routes
      .setItems(app)
      .set("Cookie", await sessionCookie())
      .expect(409);

    expect(response.body).toMatchObject({
      type: "https://distrilux.dev/problems/order-not-editable",
      title: "Conflict",
      status: 409,
      codigo: "STATUS_NAO_EDITAVEL",
    });
  });

  it("responds 422 with the code and the product of a line error", async () => {
    const { app, ordersService } = createTestApp();
    ordersService.setItems.mockRejectedValue(
      new OrderRuleError(
        "PRODUTO_INATIVO",
        "The product is inactive.",
        produtoId,
      ),
    );

    const response = await routes
      .setItems(app)
      .set("Cookie", await sessionCookie())
      .expect(422);

    expect(response.body).toMatchObject({
      type: "https://distrilux.dev/problems/inactive-product",
      status: 422,
      codigo: "PRODUTO_INATIVO",
      produtoId,
    });
  });

  it.each([
    {},
    { itens: "P9001" },
    { itens: [{ quantidade: 1 }] },
    { itens: [{ produtoId: "abc", quantidade: 1 }] },
    { itens: [{ produtoId, quantidade: "1" }] },
    { itens: [], extra: true },
  ])("responds 400 to the body %o", async (body) => {
    const { app, ordersService } = createTestApp();

    await request(app)
      .put(`/pedidos/${orderId}/itens`)
      .send(body)
      .set("Cookie", await sessionCookie())
      .expect(400);
    expect(ordersService.setItems).not.toHaveBeenCalled();
  });

  it("passes a fractional or zero quantity to the service, which answers 422", async () => {
    const { app, ordersService } = createTestApp();

    await request(app)
      .put(`/pedidos/${orderId}/itens`)
      .send({ itens: [{ produtoId, quantidade: 1.5 }] })
      .set("Cookie", await sessionCookie())
      .expect(200);
    expect(ordersService.setItems).toHaveBeenCalled();
  });
});

describe("GET /pedidos", () => {
  it("responds 200 with the page and passes the user and the parsed query", async () => {
    const { app, ordersService } = createTestApp();

    const response = await request(app)
      .get("/pedidos")
      .query({
        cliente: "  C9001 ",
        clienteId,
        status: "RASCUNHO",
        pagina: "2",
      })
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(orderPageSchema.parse(response.body)).toEqual(orderPage);
    expect(ordersService.listOrders).toHaveBeenCalledWith(
      expect.objectContaining({
        id: signedInUserId,
        papel: "VENDEDOR",
        codigosVendedor: ["Patrícia Lins"],
      }),
      { cliente: "C9001", clienteId, status: "RASCUNHO", pagina: 2 },
    );
  });

  it("uses page 1 when the query has no page", async () => {
    const { app, ordersService } = createTestApp("FINANCEIRO", null);

    await request(app)
      .get("/pedidos")
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(ordersService.listOrders).toHaveBeenCalledWith(
      expect.objectContaining({ papel: "FINANCEIRO" }),
      { pagina: 1 },
    );
  });

  it("passes the salesperson filter of the sales manager", async () => {
    const { app, ordersService } = createTestApp("GERENTE", null);

    await request(app)
      .get("/pedidos")
      .query({ vendedor: "Juliana Freitas" })
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(ordersService.listOrders).toHaveBeenCalledWith(
      expect.objectContaining({ papel: "GERENTE" }),
      { vendedor: "Juliana Freitas", pagina: 1 },
    );
  });

  it("responds 403 with Problem Details when a salesperson sends the salesperson filter", async () => {
    const { app, ordersService } = createTestApp();
    ordersService.listOrders.mockRejectedValue(new OrderListForbiddenError());

    const response = await request(app)
      .get("/pedidos")
      .query({ vendedor: "Juliana Freitas" })
      .set("Cookie", await sessionCookie())
      .expect(403);

    expect(response.headers["content-type"]).toMatch(
      /application\/problem\+json/,
    );
    expect(response.body).toMatchObject({ status: 403, title: "Forbidden" });
  });

  it.each([
    ["an invalid status", { status: "FATURADO" }],
    ["page 0", { pagina: "0" }],
    ["a page above 10000", { pagina: "10001" }],
    ["a fractional page", { pagina: "1.5" }],
    ["a page that is not a number", { pagina: "abc" }],
    ["a client id that is not a uuid", { clienteId: "abc" }],
    ["a client search above 100 characters", { cliente: "a".repeat(101) }],
    ["a salesperson code above 100 characters", { vendedor: "a".repeat(101) }],
    ["a page size", { tamanhoPagina: "100" }],
    ["a repeated status", { status: ["RASCUNHO", "ENVIANDO"] }],
  ])("responds 400 with Problem Details to %s", async (_case, query) => {
    const { app, ordersService } = createTestApp();

    const response = await request(app)
      .get("/pedidos")
      .query(query)
      .set("Cookie", await sessionCookie())
      .expect(400);

    expect(response.headers["content-type"]).toMatch(
      /application\/problem\+json/,
    );
    expect(ordersService.listOrders).not.toHaveBeenCalled();
  });

  it("answers 401 with Problem Details without a session", async () => {
    const { app } = createTestApp();

    const response = await request(app).get("/pedidos").expect(401);

    expect(response.headers["content-type"]).toMatch(
      /application\/problem\+json/,
    );
  });
});

describe("GET /pedidos/vendedores", () => {
  it.each(["GERENTE", "FINANCEIRO"] as Papel[])(
    "responds 200 with the salespeople to %s",
    async (papel) => {
      const { app } = createTestApp(papel, null);

      const response = await request(app)
        .get("/pedidos/vendedores")
        .set("Cookie", await sessionCookie())
        .expect(200);

      expect(response.body).toEqual(salespeople);
    },
  );

  it("responds 403 with Problem Details to a salesperson", async () => {
    const { app, ordersService } = createTestApp();

    const response = await request(app)
      .get("/pedidos/vendedores")
      .set("Cookie", await sessionCookie())
      .expect(403);

    expect(response.headers["content-type"]).toMatch(
      /application\/problem\+json/,
    );
    expect(ordersService.listSalespeople).not.toHaveBeenCalled();
  });

  it("is never read as an order id", async () => {
    const { app, ordersService } = createTestApp("GERENTE", null);

    await request(app)
      .get("/pedidos/vendedores")
      .set("Cookie", await sessionCookie())
      .expect(200);

    expect(ordersService.getOrder).not.toHaveBeenCalled();
  });
});

describe("order submission access", () => {
  it("requires a session", async () => {
    const { app } = createTestApp();
    await request(app).post(`/pedidos/${orderId}/enviar`).send({}).expect(401);
  });

  it.each(["FINANCEIRO", "ADMINISTRADOR"] as const)(
    "rejects %s",
    async (role) => {
      const { app } = createTestApp(role, null);
      await request(app)
        .post(`/pedidos/${orderId}/enviar`)
        .set("Cookie", await sessionCookie())
        .send({})
        .expect(403);
    },
  );

  it.each([
    ["no body", undefined],
    ["no confirmed total", {}],
  ] as const)("answers 400 with %s", async (_case, body) => {
    const { app } = createTestApp();
    const call = request(app)
      .post(`/pedidos/${orderId}/enviar`)
      .set("Cookie", await sessionCookie());
    await (body === undefined ? call : call.send(body)).expect(400);
  });
});
