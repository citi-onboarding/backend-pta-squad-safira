import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Environment } from "../../shared/config/env.js";
import type { Database } from "../../shared/database/create-database.js";
import type {
  StatusPedido,
  StatusTitulo,
} from "../../shared/database/generated/enums.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { hashPassword } from "../../shared/security/password.js";
import {
  erpCliente,
  erpTitulo,
  FakeErpCreditReader,
} from "./orders-credit-test-doubles.js";
import { PrismaOrdersRepository } from "./orders.repository.js";
import { OrdersService, PedidoNaoEstaEnviandoError } from "./orders.service.js";

// BACK-07 with PostgreSQL: the shared queries of unpaid receivables and
// unbilled orders, the same available credit in the client list, the client
// profile, and the order, and the credit check with a simulated ERP.

let container: StartedTestContainer;
let database: Database;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const password = "integration-password";
const patricia = {
  nome: "Patrícia",
  email: "patricia@distrilux.com.br",
  papel: "VENDEDOR" as const,
  codigoVendedor: "Patrícia Lins",
};
let patriciaId: string;
let productId: string;

interface Credit {
  limiteCreditoCentavos: number;
  emAbertoCentavos: number;
  vencidoCentavos: number;
  pedidosNaoFaturadosCentavos: number;
  limiteDisponivelCentavos: number;
}

let clientSeq = 0;

async function createClient(codigoErp: string): Promise<string> {
  clientSeq += 1;
  const row = await database.cliente.create({
    data: {
      codigoErp,
      razaoSocial: `Cliente ${codigoErp}`,
      cnpj: `5566677700${String(clientSeq).padStart(4, "0")}`,
      cidade: "Recife",
      uf: "PE",
      segmento: "Construtora",
      codigoVendedor: patricia.codigoVendedor,
      limiteCreditoCentavos: 2_000_000,
      status: "ATIVO",
      atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
    },
  });
  return row.id;
}

let titleSeq = 0;

async function createReceivable(
  clienteId: string,
  valorCentavos: number,
  pedidoErp: string,
  status: StatusTitulo = "EM_ABERTO",
): Promise<void> {
  titleSeq += 1;
  await database.titulo.create({
    data: {
      numero: `NF-${String(70_000 + titleSeq)}`,
      parcela: 1,
      clienteId,
      pedidoErp,
      valorCentavos,
      emissao: new Date("2026-11-20"),
      // Far in the future, so it stays open whatever day the test runs.
      vencimento: new Date("2099-12-31"),
      pagamento: status === "PAGO" ? new Date("2026-11-25") : null,
      status,
      origem: "ERP",
      atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
    },
  });
}

async function createOrder(
  clienteId: string,
  status: StatusPedido,
  totalCentavos: number,
  numeroErp: string | null = null,
): Promise<string> {
  const row = await database.pedido.create({
    data: {
      clienteId,
      vendedorId: patriciaId,
      status,
      totalCentavos,
      numeroErp,
      historico: {
        create: { de: null, para: "RASCUNHO", usuarioId: patriciaId },
      },
    },
  });
  return row.id;
}

async function signIn() {
  const agent = request.agent(app);
  await agent
    .post("/auth/login")
    .send({ email: patricia.email, senha: password })
    .expect(200);
  return agent;
}

describe("order credit with PostgreSQL", () => {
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

    const user = await database.usuario.create({
      data: { ...patricia, senhaHash: await hashPassword(password) },
    });
    patriciaId = user.id;
    const product = await database.produto.create({
      data: {
        codigoErp: "P9001",
        descricao: "Cabo flexível 2,5 mm² 100 m",
        categoria: "Elétrica",
        unidade: "rolo",
        precoTabelaCentavos: 28_990,
        ativo: true,
        atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
      },
    });
    productId = product.id;

    const environment: Environment = {
      NODE_ENV: "test",
      SERVER_HOST: "0.0.0.0",
      SERVER_PORT: 3001,
      LOG_LEVEL: "silent",
      CORS_ORIGINS: "http://localhost:5173",
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: "a-test-secret-that-is-long-enough-for-hs256",
      ERP_API_URL: "https://erp.example.com",
      ERP_API_KEY: "erp-test-key",
      TRUST_PROXY: 0,
      corsOrigins: ["http://localhost:5173"],
    };
    app = createApp({
      database,
      environment,
      signInAttemptsPerMinute: 1000,
      erpClient: {} as ErpClient,
    });
  });

  afterAll(async () => {
    await database.$disconnect();
    await container.stop();
  });

  it("shows the same available credit in the client list, the client profile, and the order", async () => {
    const clienteId = await createClient("C8001");
    const agent = await signIn();
    // The draft is opened first: POST /pedidos would reuse Patrícia's order
    // blocked by credit (BACK-06).
    const opened = await agent.post("/pedidos").send({ clienteId }).expect(201);
    const orderId = (opened.body as { id: string }).id;
    await agent
      .put(`/pedidos/${orderId}/itens`)
      .send({ itens: [{ produtoId: productId, quantidade: 2 }] })
      .expect(200);
    await createReceivable(clienteId, 500_000, "4000");
    // Sent and not invoiced: deducted.
    await createOrder(clienteId, "ENVIADO_AO_ERP", 300_000, "5001");
    // Being sent: deducted.
    await createOrder(clienteId, "ENVIANDO", 100_000);
    // Invoiced and already paid: counted by its receivable, which is paid.
    await createOrder(clienteId, "ENVIADO_AO_ERP", 200_000, "5002");
    await createReceivable(clienteId, 200_000, "5002", "PAGO");
    // Statuses that do not use credit.
    await createOrder(clienteId, "ERRO_DE_ENVIO", 400_000);
    await createOrder(clienteId, "BLOQUEADO_POR_CREDITO", 400_000);

    const order = (await agent.get(`/pedidos/${orderId}`).expect(200)).body as {
      credito: Credit;
      disponivelAposPedidoCentavos: number;
    };
    const profile = (await agent.get(`/clientes/${clienteId}`).expect(200))
      .body as { credito: Credit };
    const list = (await agent.get("/clientes?busca=C8001").expect(200))
      .body as { itens: { id: string; limiteDisponivelCentavos: number }[] };

    // 2,000,000 − 500,000 − 300,000 − 100,000.
    const expected: Credit = {
      limiteCreditoCentavos: 2_000_000,
      emAbertoCentavos: 500_000,
      vencidoCentavos: 0,
      pedidosNaoFaturadosCentavos: 400_000,
      limiteDisponivelCentavos: 1_100_000,
    };
    expect(order.credito).toEqual(expected);
    expect(profile.credito).toEqual(expected);
    expect(
      list.itens.find((item) => item.id === clienteId)
        ?.limiteDisponivelCentavos,
    ).toBe(1_100_000);
    // The draft deducts its own total: 1,100,000 − 2 × 28,990.
    expect(order.disponivelAposPedidoCentavos).toBe(1_042_020);
  });

  it("does not deduct a sent order's own total twice", async () => {
    const clienteId = await createClient("C8002");
    const orderId = await createOrder(
      clienteId,
      "ENVIADO_AO_ERP",
      300_000,
      "6001",
    );
    const agent = await signIn();

    const order = (await agent.get(`/pedidos/${orderId}`).expect(200)).body as {
      credito: Credit;
      disponivelAposPedidoCentavos: number;
    };

    expect(order.credito.limiteDisponivelCentavos).toBe(1_700_000);
    expect(order.disponivelAposPedidoCentavos).toBe(1_700_000);
  });

  describe("conferirCredito with a simulated ERP", () => {
    // 2026-11-30 12:00 in Recife.
    const now = () => new Date("2026-11-30T15:00:00.000Z");

    it("blocks a second order that passes the limit with the first one, and the profile and the order show the same credit", async () => {
      const clienteId = await createClient("C8003");
      await createOrder(clienteId, "ENVIADO_AO_ERP", 600_000, "7001");
      const orderId = await createOrder(clienteId, "ENVIANDO", 600_000);
      const erp = new FakeErpCreditReader();
      erp.clientes.set("C8003", erpCliente("C8003"));
      const service = new OrdersService(
        new PrismaOrdersRepository(database),
        now,
        erp,
      );

      const result = await service.conferirCredito(orderId, patriciaId);

      expect(result).toMatchObject({
        podeEnviar: false,
        motivo: "CREDITO_INSUFICIENTE",
        credito: {
          limiteCreditoCentavos: 1_000_000,
          pedidosNaoFaturadosCentavos: 600_000,
          limiteDisponivelCentavos: 400_000,
        },
        totalCentavos: 600_000,
        excedenteCentavos: 200_000,
      });

      // The "done when" of BACK-07: blocked with its history entry...
      const blocked = await database.pedido.findUniqueOrThrow({
        where: { id: orderId },
        select: {
          status: true,
          historico: {
            select: { de: true, para: true, usuarioId: true, motivo: true },
            orderBy: { em: "asc" },
          },
        },
      });
      expect(blocked.status).toBe("BLOQUEADO_POR_CREDITO");
      expect(blocked.historico.at(-1)).toEqual({
        de: "ENVIANDO",
        para: "BLOQUEADO_POR_CREDITO",
        usuarioId: patriciaId,
        motivo: "Total acima do limite disponível",
      });
      // ...and the same available credit in the profile and the order.
      const agent = await signIn();
      const order = (await agent.get(`/pedidos/${orderId}`).expect(200))
        .body as { credito: Credit };
      const profile = (await agent.get(`/clientes/${clienteId}`).expect(200))
        .body as { credito: Credit };
      expect(order.credito).toEqual(profile.credito);
      expect(profile.credito.limiteDisponivelCentavos).toBe(1_400_000);
    });

    it("retains a reservation when sync records an invoice during the live ERP read", async () => {
      const codigoErp = "C8005";
      const clienteId = await createClient(codigoErp);
      await createOrder(clienteId, "ENVIADO_AO_ERP", 600_000, "8101");
      const orderId = await createOrder(clienteId, "ENVIANDO", 600_000);
      const erp = new FakeErpCreditReader();
      erp.clientes.set(codigoErp, erpCliente(codigoErp));
      const service = new OrdersService(
        new PrismaOrdersRepository(database),
        now,
        {
          getCliente: erp.getCliente.bind(erp),
          listTitulos: async (query) => {
            const page = await erp.listTitulos(query);
            await createReceivable(clienteId, 600_000, "8101");
            return page;
          },
        },
      );

      const result = await service.conferirCredito(orderId, patriciaId);

      expect(result).toMatchObject({
        podeEnviar: false,
        motivo: "CREDITO_INSUFICIENTE",
        credito: {
          emAbertoCentavos: 0,
          pedidosNaoFaturadosCentavos: 600_000,
          limiteDisponivelCentavos: 400_000,
        },
        excedenteCentavos: 200_000,
      });
    });

    it("leaves a newer sending attempt and its history intact", async () => {
      const codigoErp = "C8006";
      const clienteId = await createClient(codigoErp);
      const orderId = await createOrder(clienteId, "ENVIANDO", 1_200_000);
      const where = { id: orderId };
      const include = { historico: { orderBy: { em: "asc" } } } as const;
      const original = await database.pedido.findUniqueOrThrow({
        where,
        include,
      });
      const resumedAt = new Date(original.atualizadoEm.getTime() + 180_001);
      const erp = new FakeErpCreditReader();
      erp.clientes.set(codigoErp, erpCliente(codigoErp));
      const service = new OrdersService(
        new PrismaOrdersRepository(database),
        now,
        {
          getCliente: erp.getCliente.bind(erp),
          listTitulos: async (query) => {
            await database.pedido.update({
              where,
              data: { status: "ENVIANDO", atualizadoEm: resumedAt },
            });
            return erp.listTitulos(query);
          },
        },
      );

      const result = await service
        .conferirCredito(orderId, patriciaId)
        .catch((error: unknown) => error);
      const resumed = await database.pedido.findUniqueOrThrow({
        where,
        include,
      });

      expect(resumed).toMatchObject({
        status: "ENVIANDO",
        atualizadoEm: resumedAt,
        historico: original.historico,
      });
      expect(result).toBeInstanceOf(PedidoNaoEstaEnviandoError);
    });

    it("counts once an order the ERP invoiced after the last sync", async () => {
      const clienteId = await createClient("C8004");
      await createOrder(clienteId, "ENVIADO_AO_ERP", 600_000, "8001");
      const orderId = await createOrder(clienteId, "ENVIANDO", 400_000);
      const erp = new FakeErpCreditReader();
      erp.clientes.set("C8004", erpCliente("C8004"));
      erp.titulos.set("C8004", [
        erpTitulo("C8004", { pedidoErp: 8_001, valorCentavos: 600_000 }),
      ]);
      const service = new OrdersService(
        new PrismaOrdersRepository(database),
        now,
        erp,
      );

      const result = await service.conferirCredito(orderId, patriciaId);

      expect(result).toMatchObject({
        podeEnviar: true,
        credito: {
          emAbertoCentavos: 600_000,
          pedidosNaoFaturadosCentavos: 0,
          limiteDisponivelCentavos: 400_000,
        },
        excedenteCentavos: 0,
      });
    });
  });
});
