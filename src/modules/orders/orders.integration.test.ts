import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { parseEnvironment } from "../../shared/config/env.js";
import type { Database } from "../../shared/database/create-database.js";
import type { Papel } from "../../shared/database/generated/enums.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { hashPassword } from "../../shared/security/password.js";

let container: StartedTestContainer;
let database: Database;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const createErpOrder = vi.fn();
const password = "integration-password";
const users = {
  patricia: {
    nome: "Patrícia",
    email: "patricia@distrilux.com.br",
    papel: "VENDEDOR",
    codigoVendedor: "Patrícia Lins",
  },
  juliana: {
    nome: "Juliana Freitas",
    email: "juliana@distrilux.com.br",
    papel: "VENDEDOR",
    codigoVendedor: "Juliana Freitas",
  },
  gerente: {
    nome: "Renata",
    email: "renata@distrilux.com.br",
    papel: "GERENTE",
    codigoVendedor: null,
  },
} satisfies Record<
  string,
  { nome: string; email: string; papel: Papel; codigoVendedor: string | null }
>;

interface OrderBody {
  id: string;
  numero: number;
  status: string;
  itens: { produtoId: string; quantidade: number; subtotalCentavos: number }[];
  totalCentavos: number;
  credito: { limiteDisponivelCentavos: number };
  disponivelAposPedidoCentavos: number;
  historico: { de: string | null; para: string; usuario: { nome: string } }[];
}

type ClientCode =
  "C9001" | "C9002" | "C9003" | "C9004" | "C9005" | "C9006" | "C9101";
type ProductCode = "P9001" | "P9002" | "P9099";
const clientIds = {} as Record<ClientCode, string>;
const productIds = {} as Record<ProductCode, string>;

async function signInAs(user: keyof typeof users) {
  const agent = request.agent(app);
  await agent
    .post("/auth/login")
    .send({ email: users[user].email, senha: password })
    .expect(200);
  return agent;
}

function items(...lines: [ProductCode, number][]) {
  return {
    itens: lines.map(([codigo, quantidade]) => ({
      produtoId: productIds[codigo],
      quantidade,
    })),
  };
}

const clientDefaults = {
  cidade: "Recife",
  uf: "PE",
  segmento: "Construtora",
  codigoVendedor: "Patrícia Lins",
  limiteCreditoCentavos: 2_000_000,
  status: "ATIVO" as const,
  atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
};

describe("order assembly with PostgreSQL", () => {
  it("exposes the expired contract on the profile and editable order and refuses HTTP submission", async () => {
    const customer = await database.cliente.create({
      data: {
        ...clientDefaults,
        codigoErp: "C-EXPIRY",
        razaoSocial: "Expiry fixture",
        cnpj: "11222333009999",
      },
    });
    await database.contrato.create({
      data: {
        numero: "CT-EXPIRY-HTTP",
        clienteId: customer.id,
        inicio: new Date("2000-01-01"),
        fim: new Date("2001-12-31"),
        avisoPrevioDias: 30,
        dataLimiteAviso: new Date("2001-12-01"),
        renovacaoAutomatica: false,
        arquivo: "expiry-test.pdf",
      },
    });
    const agent = await signInAs("patricia");
    const opened = await agent
      .post("/pedidos")
      .send({ clienteId: customer.id })
      .expect(201);
    const orderPath = `/pedidos/${(opened.body as OrderBody).id}`;
    const saved = await agent
      .put(orderPath + "/itens")
      .send(items(["P9001", 1]))
      .expect(200);
    const profile = await agent.get("/clientes/" + customer.id).expect(200);
    const detail = await agent.get(orderPath).expect(200);
    expect.soft(profile.body.contratoVencidoEm).toBe("2001-12-31");
    expect.soft(detail.body.cliente.contratoVencidoEm).toBe("2001-12-31");
    const refusal = await agent
      .post(orderPath + "/enviar")
      .send({ totalConfirmadoCentavos: saved.body.totalCentavos });
    expect(createErpOrder).not.toHaveBeenCalled();
    expect(refusal.status).toBe(422);
    expect(refusal.body).toMatchObject({
      type: "https://distrilux.dev/problems/order-contract-expired",
      codigo: "CONTRATO_VENCIDO",
      contratoVencidoEm: "2001-12-31",
    });
    // Expiry comes before credit: the zero ERP limit writes no credit block.
    const after = await agent.get(orderPath).expect(200);
    const history = after.body.historico as { de: string; para: string }[];
    expect(after.body.status).toBe("RASCUNHO");
    // The draft's creation and both transitions can share a millisecond, so
    // the history order among them is not asserted.
    expect(history.map(({ de, para }) => [de, para])).toEqual(
      expect.arrayContaining([
        ["RASCUNHO", "ENVIANDO"],
        ["ENVIANDO", "RASCUNHO"],
      ]),
    );
    expect(history.some(({ para }) => para === "BLOQUEADO_POR_CREDITO")).toBe(
      false,
    );
  });

  beforeAll(async () => {
    container = await new GenericContainer("postgres:17-alpine")
      .withEnvironment({
        POSTGRES_USER: "postgres",
        POSTGRES_PASSWORD: "postgres",
        POSTGRES_DB: "integration",
      })
      .withExposedPorts(5432)
      .withWaitStrategy(
        Wait.forLogMessage(/database system is ready to accept connections/),
      )
      .start();
    const databaseUrl = `postgresql://postgres:postgres@${container.getHost()}:${String(container.getMappedPort(5432))}/integration`;
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: "pipe",
      },
    );
    const { createDatabase } =
      await import("../../shared/database/create-database.js");
    const { createApp } = await import("../../app/create-app.js");
    database = createDatabase(databaseUrl);

    const senhaHash = await hashPassword(password);
    await database.usuario.createMany({
      data: Object.values(users).map((user) => ({ ...user, senhaHash })),
    });

    const clients: {
      codigoErp: ClientCode;
      razaoSocial: string;
      status?: "BLOQUEADO";
      limiteCreditoCentavos?: number;
      codigoVendedor?: string;
    }[] = [
      { codigoErp: "C9001", razaoSocial: "Construtora Exemplo Ltda" },
      {
        codigoErp: "C9002",
        razaoSocial: "Revenda Exemplo ME",
        status: "BLOQUEADO" as const,
        limiteCreditoCentavos: 850_000,
      },
      { codigoErp: "C9003", razaoSocial: "Concorrência de rascunhos" },
      { codigoErp: "C9004", razaoSocial: "Concorrência de itens" },
      { codigoErp: "C9005", razaoSocial: "Bloqueada depois do rascunho" },
      { codigoErp: "C9006", razaoSocial: "Pedido acima do limite" },
      {
        codigoErp: "C9101",
        razaoSocial: "Cliente da Juliana",
        codigoVendedor: "Juliana Freitas",
      },
    ];
    for (const [index, client] of clients.entries()) {
      const row = await database.cliente.create({
        data: {
          ...clientDefaults,
          cnpj: `1122233300${String(index).padStart(4, "0")}`,
          ...client,
        },
      });
      clientIds[client.codigoErp] = row.id;
    }

    const products: {
      codigoErp: ProductCode;
      descricao: string;
      unidade: string;
      precoTabelaCentavos: number;
      ativo: boolean;
    }[] = [
      {
        codigoErp: "P9001",
        descricao: "Cabo flexível 2,5 mm² 100 m",
        unidade: "rolo",
        precoTabelaCentavos: 28_990,
        ativo: true,
      },
      {
        codigoErp: "P9002",
        descricao: "Disjuntor bipolar 32 A",
        unidade: "un",
        precoTabelaCentavos: 4_750,
        ativo: true,
      },
      {
        codigoErp: "P9099",
        descricao: "Fora de linha",
        unidade: "un",
        precoTabelaCentavos: 100,
        ativo: false,
      },
    ];
    for (const product of products) {
      const row = await database.produto.create({
        data: {
          ...product,
          categoria: "Elétrica",
          atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
        },
      });
      productIds[product.codigoErp] = row.id;
    }

    const environment = parseEnvironment({
      NODE_ENV: "test",
      SERVER_HOST: "0.0.0.0",
      SERVER_PORT: "3001",
      LOG_LEVEL: "silent",
      CORS_ORIGINS: "http://localhost:5173",
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: "a-test-secret-that-is-long-enough-for-hs256",
      ERP_API_URL: "https://erp.example.com",
      ERP_API_KEY: "erp-test-key",
      TRUST_PROXY: "0",
    });
    app = createApp({
      database,
      environment,
      signInAttemptsPerMinute: 1000,
      erpClient: {
        listPedidos: vi.fn(),
        listProdutos: vi.fn(),
        criarPedido: createErpOrder,
        getCliente: (codigo: string) =>
          Promise.resolve({
            codigo,
            status: "ATIVO",
            limiteCreditoCentavos: 0,
          }),
        listTitulos: () =>
          Promise.resolve({
            dados: [],
            pagina: 1,
            tamanho: 50,
            total: 0,
            totalPaginas: 1,
          }),
      } as unknown as ErpClient,
    });
  });

  afterAll(async () => {
    await database.$disconnect();
    await container.stop();
  });

  it("lets Patrícia build an order for C9001, reopen it, and see items and total", async () => {
    const patricia = await signInAs("patricia");

    const opened = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9001 })
      .expect(201);
    const draft = opened.body as OrderBody;
    expect(draft).toMatchObject({ status: "RASCUNHO", totalCentavos: 0 });
    expect(Number.isInteger(draft.numero)).toBe(true);

    await patricia
      .put(`/pedidos/${draft.id}/itens`)
      .send(items(["P9001", 2], ["P9002", 10]))
      .expect(200);
    const reopened = await patricia.get(`/pedidos/${draft.id}`).expect(200);
    const order = reopened.body as OrderBody;

    expect(
      order.itens.map(({ produtoId, quantidade, subtotalCentavos }) => [
        produtoId,
        quantidade,
        subtotalCentavos,
      ]),
    ).toEqual([
      [productIds.P9001, 2, 57_980],
      [productIds.P9002, 10, 47_500],
    ]);
    expect(order.totalCentavos).toBe(105_480);
    expect(order.credito.limiteDisponivelCentavos).toBe(2_000_000);
    expect(order.disponivelAposPedidoCentavos).toBe(1_894_520);
    expect(order.historico).toEqual([
      expect.objectContaining({
        de: null,
        para: "RASCUNHO",
        usuario: expect.objectContaining({ nome: "Patrícia" }) as unknown,
      }),
    ]);

    const again = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9001 })
      .expect(200);
    expect((again.body as OrderBody).id).toBe(draft.id);
  });

  it("reopens the draft with the lines in the order the user entered them", async () => {
    const patricia = await signInAs("patricia");
    const { body } = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9001 })
      .expect(200);
    const orderId = (body as OrderBody).id;

    await patricia
      .put(`/pedidos/${orderId}/itens`)
      .send(items(["P9002", 10], ["P9001", 2], ["P9002", 1]))
      .expect(200);
    const reopened = await patricia.get(`/pedidos/${orderId}`).expect(200);

    expect(
      (reopened.body as OrderBody).itens.map(({ produtoId, quantidade }) => [
        produtoId,
        quantidade,
      ]),
    ).toEqual([
      [productIds.P9002, 11],
      [productIds.P9001, 2],
    ]);
  });

  it("refuses a draft for C9002, which is blocked", async () => {
    const patricia = await signInAs("patricia");

    const response = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9002 })
      .expect(422);

    expect(response.body).toMatchObject({ codigo: "CLIENTE_BLOQUEADO" });
    expect(
      await database.pedido.count({ where: { clienteId: clientIds.C9002 } }),
    ).toBe(0);
  });

  it("answers 404 for a client or an order of another portfolio", async () => {
    const patricia = await signInAs("patricia");
    const juliana = await signInAs("juliana");
    const { body } = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9001 })
      .expect(200);

    await juliana
      .post("/pedidos")
      .send({ clienteId: clientIds.C9001 })
      .expect(404);
    await juliana.get(`/pedidos/${(body as OrderBody).id}`).expect(404);
    await juliana
      .put(`/pedidos/${(body as OrderBody).id}/itens`)
      .send(items(["P9001", 1]))
      .expect(404);
  });

  it("refuses inactive and unknown products with their codes", async () => {
    const patricia = await signInAs("patricia");
    const { body } = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9001 })
      .expect(200);
    const unknown = "7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a9999";

    const inactive = await patricia
      .put(`/pedidos/${(body as OrderBody).id}/itens`)
      .send(items(["P9099", 1]))
      .expect(422);
    const missing = await patricia
      .put(`/pedidos/${(body as OrderBody).id}/itens`)
      .send({ itens: [{ produtoId: unknown, quantidade: 1 }] })
      .expect(422);

    expect(inactive.body).toMatchObject({
      codigo: "PRODUTO_INATIVO",
      produtoId: productIds.P9099,
    });
    expect(missing.body).toMatchObject({
      codigo: "PRODUTO_NAO_ENCONTRADO",
      produtoId: unknown,
    });
  });

  it("brings an order blocked by credit back to RASCUNHO and records it newest first", async () => {
    const patricia = await signInAs("patricia");
    const { body } = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9001 })
      .expect(200);
    const orderId = (body as OrderBody).id;
    const patriciaId = (
      await database.usuario.findUniqueOrThrow({
        where: { email: users.patricia.email },
      })
    ).id;
    await database.pedido.update({
      where: { id: orderId },
      data: { status: "BLOQUEADO_POR_CREDITO" },
    });
    await database.historicoStatus.create({
      data: {
        pedidoId: orderId,
        de: "RASCUNHO",
        para: "BLOQUEADO_POR_CREDITO",
        usuarioId: patriciaId,
      },
    });

    const reopened = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9001 })
      .expect(200);
    expect((reopened.body as OrderBody).id).toBe(orderId);

    const changed = await patricia
      .put(`/pedidos/${orderId}/itens`)
      .send(items(["P9002", 1]))
      .expect(200);

    expect((changed.body as OrderBody).status).toBe("RASCUNHO");
    expect(
      (changed.body as OrderBody).historico.map(({ de, para }) => [de, para]),
    ).toEqual([
      ["BLOQUEADO_POR_CREDITO", "RASCUNHO"],
      ["RASCUNHO", "BLOQUEADO_POR_CREDITO"],
      [null, "RASCUNHO"],
    ]);

    await database.pedido.update({
      where: { id: orderId },
      data: { status: "ENVIADO_AO_ERP" },
    });
    const refused = await patricia
      .put(`/pedidos/${orderId}/itens`)
      .send(items(["P9001", 1]))
      .expect(409);
    expect(refused.body).toMatchObject({ codigo: "STATUS_NAO_EDITAVEL" });
  });

  it("accepts item changes when the client became BLOQUEADO after the draft", async () => {
    const patricia = await signInAs("patricia");
    const { body } = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9005 })
      .expect(201);
    await database.cliente.update({
      where: { id: clientIds.C9005 },
      data: { status: "BLOQUEADO" },
    });

    const changed = await patricia
      .put(`/pedidos/${(body as OrderBody).id}/itens`)
      .send(items(["P9001", 1]))
      .expect(200);

    expect((changed.body as OrderBody).totalCentavos).toBe(28_990);
  });

  it("leaves one draft when the same user opens it twice at the same time", async () => {
    const patricia = await signInAs("patricia");

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        patricia.post("/pedidos").send({ clienteId: clientIds.C9003 }),
      ),
    );

    const ids = new Set(responses.map(({ body }) => (body as OrderBody).id));
    expect(ids.size).toBe(1);
    expect(responses.map(({ status }) => status).sort()).toEqual([
      200, 200, 200, 200, 201,
    ]);
    expect(
      await database.pedido.count({ where: { clienteId: clientIds.C9003 } }),
    ).toBe(1);
  });

  it("keeps the complete list of one of two item changes at the same time", async () => {
    const patricia = await signInAs("patricia");
    const { body } = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9004 })
      .expect(201);
    const orderId = (body as OrderBody).id;
    const listA = items(["P9001", 1]);
    const listB = items(["P9002", 3], ["P9001", 2]);

    for (let round = 0; round < 5; round += 1) {
      await Promise.all([
        patricia.put(`/pedidos/${orderId}/itens`).send(listA).expect(200),
        patricia.put(`/pedidos/${orderId}/itens`).send(listB).expect(200),
      ]);

      const stored = await database.itemPedido.findMany({
        where: { pedidoId: orderId },
        select: { produtoId: true, quantidade: true },
      });
      const lines = stored
        .map(
          ({ produtoId, quantidade }) => `${produtoId}:${String(quantidade)}`,
        )
        .sort();
      const expected = [listA, listB].map(({ itens }) =>
        itens
          .map(
            ({ produtoId, quantidade }) => `${produtoId}:${String(quantidade)}`,
          )
          .sort(),
      );
      expect(expected).toContainEqual(lines);
      const order = await database.pedido.findUniqueOrThrow({
        where: { id: orderId },
      });
      expect([28_990, 3 * 4_750 + 2 * 28_990]).toContain(order.totalCentavos);
    }
  });

  it("answers 422, not 500, when the total would pass the database limit", async () => {
    const patricia = await signInAs("patricia");
    const { body } = await patricia
      .post("/pedidos")
      .send({ clienteId: clientIds.C9006 })
      .expect(201);
    const orderId = (body as OrderBody).id;
    // 50 × 9999 × 4750 = 2374762500 cents, above the Int limit 2147483647.
    const created = await database.produto.createManyAndReturn({
      data: Array.from({ length: 50 }, (_, index) => ({
        codigoErp: `LIM${String(index + 1).padStart(2, "0")}`,
        descricao: `Produto do limite ${String(index + 1).padStart(2, "0")}`,
        categoria: "Elétrica",
        unidade: "un",
        precoTabelaCentavos: 4_750,
        ativo: true,
        atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
      })),
      select: { id: true },
    });

    const response = await patricia
      .put(`/pedidos/${orderId}/itens`)
      .send({
        itens: created.map(({ id }) => ({ produtoId: id, quantidade: 9_999 })),
      })
      .expect(422);

    expect(response.body).toMatchObject({
      type: "https://distrilux.dev/problems/amount-too-large",
      codigo: "VALOR_ACIMA_DO_PERMITIDO",
    });
    expect(response.body).not.toHaveProperty("produtoId");
    expect(
      await database.itemPedido.count({ where: { pedidoId: orderId } }),
    ).toBe(0);
  });

  it("gives every order its own sequential number", async () => {
    const orders = await database.pedido.findMany({
      select: { numero: true },
      orderBy: { numero: "asc" },
    });

    expect(orders.length).toBeGreaterThan(1);
    expect(new Set(orders.map(({ numero }) => numero)).size).toBe(
      orders.length,
    );
  });
});
