import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import request from "supertest";
import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { parseEnvironment } from "../../shared/config/env.js";
import type { Database } from "../../shared/database/create-database.js";
import type { Prisma } from "../../shared/database/generated/client.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { hashPassword } from "../../shared/security/password.js";
import { orderSchema } from "./orders.schemas.js";

const users = {
  uploader: {
    email: "uploader-ia03@example.test",
    nome: "Synthetic Uploader",
    papel: "VENDEDOR",
    codigoVendedor: "V9901",
  },
  otherSeller: {
    email: "other-ia03@example.test",
    nome: "Synthetic Other Seller",
    papel: "VENDEDOR",
    codigoVendedor: "V9902",
  },
  manager: {
    email: "manager-ia03@example.test",
    nome: "Synthetic Manager",
    papel: "GERENTE",
    codigoVendedor: null,
  },
} as const;

type User = keyof typeof users;
type Document = Prisma.DocumentoUncheckedCreateInput;
type Customer = Prisma.ClienteUncheckedCreateInput;
type App = ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const password = "synthetic-ia03-password";
const filename = "synthetic-document-order.pdf";
const documentSelections = {
  situacao: true,
  confirmadoPorId: true,
  confirmadoEm: true,
} as const;
const unconfirmed = { confirmadoPorId: null, confirmadoEm: null };

let container: StartedTestContainer | undefined;
let database: Database;
let app: App;
let nextCustomer = 9_900;
const userIds = {} as Record<User, string>;

beforeAll(async () => {
  container = await new GenericContainer("postgres:17-alpine")
    .withEnvironment({
      POSTGRES_USER: "postgres",
      POSTGRES_PASSWORD: "postgres",
      POSTGRES_DB: "integration",
    })
    .withExposedPorts(5432)
    .withWaitStrategy(
      Wait.forLogMessage(/database system is ready to accept connections/, 2),
    )
    .start();
  const databaseUrl = `postgresql://postgres:postgres@${container.getHost()}:${container.getMappedPort(5432)}/integration`;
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
  for (const key of Object.keys(users) as User[]) {
    const user = await database.usuario.create({
      data: { ...users[key], senhaHash },
    });
    userIds[key] = user.id;
  }

  app = createApp({
    database,
    environment: parseEnvironment({
      NODE_ENV: "test",
      SERVER_HOST: "0.0.0.0",
      SERVER_PORT: "3001",
      LOG_LEVEL: "silent",
      CORS_ORIGINS: "http://localhost:5173",
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: "synthetic-ia03-session-secret-long-enough-for-hs256",
      ERP_API_URL: "https://erp.example.test",
      ERP_API_KEY: "synthetic-ia03-erp-key",
      TRUST_PROXY: "0",
    }),
    signInAttemptsPerMinute: 1_000,
    erpClient: {
      getCliente: vi.fn(),
      listTitulos: vi.fn(),
      criarPedido: vi.fn(),
    } as unknown as ErpClient,
  });
});

afterAll(async () => {
  await database?.$disconnect();
  await container?.stop();
});

async function signIn(key: User = "uploader") {
  const agent = request.agent(app);
  await agent
    .post("/auth/login")
    .send({ email: users[key].email, senha: password })
    .expect(200);
  return agent;
}

function customer(overrides: Partial<Customer> = {}) {
  const codigoErp = `C${++nextCustomer}`;
  return database.cliente.create({
    data: {
      codigoErp,
      razaoSocial: `Cliente de Teste ${codigoErp}`,
      cnpj: `${codigoErp.slice(1)}0000000000`,
      cidade: "Recife",
      uf: "PE",
      segmento: "Teste",
      codigoVendedor: users.uploader.codigoVendedor,
      limiteCreditoCentavos: 100_000,
      status: "ATIVO",
      atualizadoNoErpEm: new Date("2026-12-01T12:00:00Z"),
      ...overrides,
    },
  });
}

function document(clienteId: string, overrides: Partial<Document> = {}) {
  return database.documento.create({
    data: {
      arquivo: filename,
      tipo: "PEDIDO",
      clienteId,
      enviadoPorId: userIds.uploader,
      situacao: "AGUARDANDO_CONFIRMACAO",
      ...overrides,
    },
  });
}

function confirmation(documentId: string) {
  return database.documento.findUniqueOrThrow({
    where: { id: documentId },
    select: documentSelections,
  });
}

function linkedOrders(documentoId: string) {
  return database.pedido.findMany({
    where: { documentoId },
    include: { historico: true, itens: true },
  });
}

describe("order confirmation from a document with PostgreSQL", () => {
  it("creates a new empty linked draft alongside the existing draft and confirms the document with its history", async () => {
    const client = await customer();
    const source = await document(client.id);
    const agent = await signIn();
    const manual = await agent
      .post("/pedidos")
      .send({ clienteId: client.id })
      .expect(201);
    const previous = orderSchema.parse(manual.body);

    const response = await agent
      .post("/pedidos")
      .send({ clienteId: client.id, documentoId: source.id });
    expect.soft(response.status).toBe(201);
    const order = orderSchema.parse(response.body);
    expect.soft(order.id).not.toBe(previous.id);
    expect.soft(order.numero).toBeGreaterThan(previous.numero);
    expect.soft(order).toMatchObject({
      status: "RASCUNHO",
      itens: [],
      totalCentavos: 0,
      criadoPor: { id: userIds.uploader },
      historico: [
        {
          de: null,
          para: "RASCUNHO",
          usuario: { id: userIds.uploader },
          motivo: `Criado pela triagem do documento ${filename}`,
        },
      ],
    });
    expect.soft(await linkedOrders(source.id)).toMatchObject([
      {
        id: order.id,
        documentoId: source.id,
        historico: [
          {
            de: null,
            para: "RASCUNHO",
            motivo: `Criado pela triagem do documento ${filename}`,
          },
        ],
      },
    ]);
    expect.soft(await confirmation(source.id)).toEqual({
      situacao: "CONFIRMADO",
      confirmadoPorId: userIds.uploader,
      confirmadoEm: expect.any(Date),
    });
    expect(
      await database.pedido.findUniqueOrThrow({ where: { id: previous.id } }),
    ).toMatchObject({ status: "RASCUNHO", documentoId: null });
  });

  it("records the manager as the confirmer of another user's document", async () => {
    const client = await customer();
    const source = await document(client.id);
    const agent = await signIn("manager");

    const response = await agent
      .post("/pedidos")
      .send({ clienteId: client.id, documentoId: source.id })
      .expect(201);

    expect.soft(await confirmation(source.id)).toMatchObject({
      situacao: "CONFIRMADO",
      confirmadoPorId: userIds.manager,
      confirmadoEm: expect.any(Date),
    });
    expect(await linkedOrders(source.id)).toMatchObject([
      { id: orderSchema.parse(response.body).id, vendedorId: userIds.manager },
    ]);
  });

  it("returns the coded 409 on a second confirmation and keeps one linked draft", async () => {
    const client = await customer();
    const source = await document(client.id);
    const agent = await signIn();
    const body = { clienteId: client.id, documentoId: source.id };

    const first = await agent.post("/pedidos").send(body).expect(201);
    const second = await agent.post("/pedidos").send(body);

    expect.soft(second.status).toBe(409);
    expect
      .soft(second.body)
      .toMatchObject({ codigo: "DOCUMENTO_JA_CONFIRMADO" });
    expect(await linkedOrders(source.id)).toMatchObject([
      { id: orderSchema.parse(first.body).id },
    ]);
  });

  it("commits one linked draft and its initial history when two requests confirm simultaneously", async () => {
    const client = await customer();
    const source = await document(client.id);
    const agent = await signIn();
    const body = { clienteId: client.id, documentoId: source.id };

    const responses = await Promise.all([
      agent.post("/pedidos").send(body),
      agent.post("/pedidos").send(body),
    ]);
    const [winner, loser] = responses.sort((a, b) => a.status - b.status);
    expect.soft([winner.status, loser.status]).toEqual([201, 409]);
    expect
      .soft(loser.body)
      .toMatchObject({ codigo: "DOCUMENTO_JA_CONFIRMADO" });
    expect
      .soft(await database.pedido.count({ where: { clienteId: client.id } }))
      .toBe(1);
    expect.soft(await linkedOrders(source.id)).toMatchObject([
      {
        id: orderSchema.parse(winner.body).id,
        historico: [
          {
            de: null,
            para: "RASCUNHO",
            motivo: `Criado pela triagem do documento ${filename}`,
          },
        ],
      },
    ]);
    expect(await confirmation(source.id)).toMatchObject({
      situacao: "CONFIRMADO",
      confirmadoPorId: userIds.uploader,
      confirmadoEm: expect.any(Date),
    });
  });

  it("rolls back the draft and its history when PostgreSQL rejects the document confirmation", async () => {
    const client = await customer();
    const source = await document(client.id, {
      arquivo: "reject-confirmation-test.pdf",
    });
    const agent = await signIn();
    await database.$executeRaw`
      ALTER TABLE "Documento" ADD CONSTRAINT "ia03_reject_confirmation"
      CHECK ("arquivo" <> 'reject-confirmation-test.pdf' OR "situacao" <> 'CONFIRMADO')
    `;

    try {
      const response = await agent
        .post("/pedidos")
        .send({ clienteId: client.id, documentoId: source.id });

      expect.soft(response.status).toBeGreaterThanOrEqual(400);
      expect
        .soft(await database.pedido.count({ where: { clienteId: client.id } }))
        .toBe(0);
      expect(await confirmation(source.id)).toEqual({
        situacao: "AGUARDANDO_CONFIRMACAO",
        ...unconfirmed,
      });
    } finally {
      await database.$executeRaw`ALTER TABLE "Documento" DROP CONSTRAINT "ia03_reject_confirmation"`;
    }
  });

  it("rejects a salesperson of another portfolio before inspecting the inaccessible document", async () => {
    const client = await customer({ status: "BLOQUEADO" });
    const source = await document(client.id);
    const agent = await signIn("otherSeller");

    await agent
      .post("/pedidos")
      .send({ clienteId: client.id, documentoId: source.id })
      .expect(404);

    expect(
      await database.pedido.count({ where: { clienteId: client.id } }),
    ).toBe(0);
    expect(await confirmation(source.id)).toEqual({
      situacao: "AGUARDANDO_CONFIRMACAO",
      ...unconfirmed,
    });
  });

  it.each([
    { state: "BLOQUEADO", code: "CLIENTE_BLOQUEADO" },
    { state: "INATIVO", code: "CLIENTE_INATIVO" },
  ] as const)(
    "returns $code before looking for the document",
    async ({ state, code }) => {
      const client = await customer({ status: state });
      const agent = await signIn();

      const response = await agent
        .post("/pedidos")
        .send({ clienteId: client.id, documentoId: randomUUID() })
        .expect(422);

      expect(response.body).toMatchObject({ codigo: code });
      expect(
        await database.pedido.count({ where: { clienteId: client.id } }),
      ).toBe(0);
    },
  );

  it.each(["missing", "inaccessible"] as const)(
    "returns DOCUMENTO_NAO_ENCONTRADO when the requested document is %s",
    async (reason) => {
      const client = await customer();
      const source =
        reason === "missing"
          ? null
          : await document(client.id, {
              enviadoPorId: userIds.otherSeller,
              situacao: "CONFIRMADO",
              confirmadoPorId: userIds.otherSeller,
              confirmadoEm: new Date("2026-12-01T12:00:00Z"),
            });
      const agent = await signIn();

      const response = await agent.post("/pedidos").send({
        clienteId: client.id,
        documentoId: source?.id ?? randomUUID(),
      });

      expect.soft(response.status).toBe(422);
      expect
        .soft(response.body)
        .toMatchObject({ codigo: "DOCUMENTO_NAO_ENCONTRADO" });
      expect(
        await database.pedido.count({ where: { clienteId: client.id } }),
      ).toBe(0);
      if (source)
        expect(await confirmation(source.id)).toMatchObject({
          situacao: source.situacao,
          confirmadoPorId: source.confirmadoPorId,
          confirmadoEm: source.confirmadoEm,
        });
    },
  );

  it("rejects an already confirmed document before checking its type and customer", async () => {
    const client = await customer();
    const otherClient = await customer();
    const source = await document(otherClient.id, {
      tipo: "CONTRATO",
      situacao: "CONFIRMADO",
      confirmadoPorId: userIds.uploader,
      confirmadoEm: new Date("2026-12-01T12:00:00Z"),
    });
    const agent = await signIn();

    const response = await agent
      .post("/pedidos")
      .send({ clienteId: client.id, documentoId: source.id });

    expect.soft(response.status).toBe(409);
    expect
      .soft(response.body)
      .toMatchObject({ codigo: "DOCUMENTO_JA_CONFIRMADO" });
    expect(
      await database.pedido.count({ where: { clienteId: client.id } }),
    ).toBe(0);
    expect(await confirmation(source.id)).toEqual({
      situacao: source.situacao,
      confirmadoPorId: source.confirmadoPorId,
      confirmadoEm: source.confirmadoEm,
    });
  });

  it.each([
    { cause: "type", tipo: "CONTRATO", situacao: "AGUARDANDO_CONFIRMACAO" },
    { cause: "state", tipo: "PEDIDO", situacao: "ERRO" },
  ] as const)(
    "returns DOCUMENTO_INVALIDO for the wrong $cause before checking the document customer",
    async ({ tipo, situacao }) => {
      const client = await customer();
      const otherClient = await customer();
      const source = await document(otherClient.id, { tipo, situacao });
      const agent = await signIn();

      const response = await agent
        .post("/pedidos")
        .send({ clienteId: client.id, documentoId: source.id });

      expect.soft(response.status).toBe(422);
      expect
        .soft(response.body)
        .toMatchObject({ codigo: "DOCUMENTO_INVALIDO" });
      expect(
        await database.pedido.count({ where: { clienteId: client.id } }),
      ).toBe(0);
      expect(await confirmation(source.id)).toEqual({
        situacao,
        ...unconfirmed,
      });
    },
  );

  it("returns DOCUMENTO_DE_OUTRO_CLIENTE for an otherwise eligible document of another customer", async () => {
    const client = await customer();
    const otherClient = await customer();
    const source = await document(otherClient.id);
    const agent = await signIn();

    const response = await agent
      .post("/pedidos")
      .send({ clienteId: client.id, documentoId: source.id });

    expect.soft(response.status).toBe(422);
    expect
      .soft(response.body)
      .toMatchObject({ codigo: "DOCUMENTO_DE_OUTRO_CLIENTE" });
    expect(
      await database.pedido.count({ where: { clienteId: client.id } }),
    ).toBe(0);
    expect(await confirmation(source.id)).toEqual({
      situacao: "AGUARDANDO_CONFIRMACAO",
      ...unconfirmed,
    });
  });

  it("confirms a purchase order for an active customer with an expired contract", async () => {
    const client = await customer();
    await database.contrato.create({
      data: {
        numero: "SYNTHETIC-IA03-EXPIRY",
        clienteId: client.id,
        inicio: new Date("2000-01-01"),
        fim: new Date("2001-12-31"),
        avisoPrevioDias: 30,
        dataLimiteAviso: new Date("2001-12-01"),
        renovacaoAutomatica: false,
        arquivo: "synthetic-expired-contract.pdf",
      },
    });
    const source = await document(client.id);
    const agent = await signIn();

    const response = await agent
      .post("/pedidos")
      .send({ clienteId: client.id, documentoId: source.id })
      .expect(201);

    expect
      .soft(await linkedOrders(source.id))
      .toMatchObject([{ id: orderSchema.parse(response.body).id }]);
    expect(await confirmation(source.id)).toMatchObject({
      situacao: "CONFIRMADO",
    });
  });

  it("adds the reviewed items through PUT only after confirmation and saves ERP table prices", async () => {
    const client = await customer();
    const source = await document(client.id);
    const product = await database.produto.create({
      data: {
        codigoErp: "P99001",
        descricao: "Produto de Teste P99001",
        categoria: "Teste",
        unidade: "UN",
        precoTabelaCentavos: 1_275,
        ativo: true,
        atualizadoNoErpEm: new Date("2026-12-01T12:00:00Z"),
      },
    });
    await database.execucaoAgente.create({
      data: {
        documentoId: source.id,
        passos: [],
        ferramentasChamadas: [],
        duracaoMs: 5,
        resultado: {
          tipo: "PEDIDO",
          motivo: "Lista de materiais.",
          identificacao: "INDICADO",
          cnpjNoDocumento: null,
          nomeNoDocumento: null,
          candidatos: [],
          alertas: [],
          observacoes: [],
          itensPropostos: [
            {
              produto: product.codigoErp,
              descricao_no_documento: product.descricao,
              quantidade: 3,
              unidade_no_documento: "UN",
              trecho_no_documento: "3 UN Produto de Teste P99001 - R$ 9,00/un",
              preco_unitario_no_documento_centavos: 900,
            },
          ],
        },
      },
    });
    const agent = await signIn();

    const response = await agent
      .post("/pedidos")
      .send({ clienteId: client.id, documentoId: source.id })
      .expect(201);
    const opened = orderSchema.parse(response.body);
    expect(opened.itens).toEqual([]);
    expect
      .soft(await confirmation(source.id))
      .toMatchObject({ situacao: "CONFIRMADO" });

    const updated = await agent
      .put(`/pedidos/${opened.id}/itens`)
      .send({ itens: [{ produtoId: product.id, quantidade: 3 }] })
      .expect(200);

    expect.soft(orderSchema.parse(updated.body)).toMatchObject({
      totalCentavos: 3_825,
      itens: [
        {
          produtoId: product.id,
          quantidade: 3,
          precoUnitarioCentavos: 1_275,
          subtotalCentavos: 3_825,
        },
      ],
    });
    expect(await linkedOrders(source.id)).toMatchObject([
      {
        id: opened.id,
        itens: [
          {
            produtoId: product.id,
            quantidade: 3,
            precoUnitarioCentavos: 1_275,
          },
        ],
      },
    ]);
  });
});
