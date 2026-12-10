import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { problemHandler } from "../../shared/http/problem.js";
import {
  c9001,
  c9002,
  c9003,
  c9101,
  InMemoryOrdersRepository,
  patricia,
} from "./orders-test-doubles.js";
import { createOrdersRouter } from "./orders.router.js";
import { orderSchema } from "./orders.schemas.js";
import { OrdersService } from "./orders.service.js";

const missingDocumentId = "90000000-0000-4000-8000-000000000001";

function setup() {
  const repository = new InMemoryOrdersRepository();
  const app = express();
  app.use(express.json());
  app.use(
    "/pedidos",
    createOrdersRouter({
      ordersService: new OrdersService(
        repository,
        () => new Date("2026-12-09T12:00:00Z"),
        { getCliente: vi.fn(), listTitulos: vi.fn() },
      ),
      authenticate(req, _res, next) {
        req.user = {
          ...patricia,
          nome: "Synthetic Salesperson",
          ativo: true,
          codigoVendedor: "Patrícia Lins",
        };
        next();
      },
    }),
  );
  app.use(problemHandler);

  return {
    repository,
    post: (clienteId: string, documentoId?: string) =>
      request(app).post("/pedidos").send({ clienteId, documentoId }),
  };
}

describe("draft opening HTTP compatibility", () => {
  it("opens an empty manual draft without a document", async () => {
    const { post, repository } = setup();
    const response = await post(c9001.id).expect(201);
    const order = orderSchema.parse(response.body);

    expect(order).toMatchObject({
      status: "RASCUNHO",
      itens: [],
      totalCentavos: 0,
      criadoPor: { id: patricia.id },
      historico: [
        {
          de: null,
          para: "RASCUNHO",
          usuario: { id: patricia.id },
          motivo: null,
        },
      ],
    });
    expect(order.numero).toBeGreaterThan(0);
    expect(repository.orders.size).toBe(1);
  });

  it("reuses the salesperson's open manual draft without a document", async () => {
    const { post, repository } = setup();
    const existingId = repository.addOrder(c9001.id, patricia.id, "RASCUNHO");

    const response = await post(c9001.id).expect(200);
    expect(orderSchema.parse(response.body).id).toBe(existingId);
    expect(repository.orders.size).toBe(1);
  });

  it("checks the portfolio before the customer's status and the document", async () => {
    const { post, repository } = setup();
    repository.clients.set(c9101.id, { ...c9101, status: "BLOQUEADO" });

    await post(c9101.id, missingDocumentId).expect(404);
    expect(repository.orders.size).toBe(0);
  });

  it.each([
    { customer: c9002, code: "CLIENTE_BLOQUEADO" },
    { customer: c9003, code: "CLIENTE_INATIVO" },
  ])(
    "returns $code before evaluating a missing document",
    async ({ customer, code }) => {
      const { post, repository } = setup();

      const response = await post(customer.id, missingDocumentId).expect(422);
      expect(response.body).toMatchObject({ codigo: code });
      expect(repository.orders.size).toBe(0);
    },
  );
});
