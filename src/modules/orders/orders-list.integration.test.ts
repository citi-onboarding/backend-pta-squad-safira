import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Environment } from "../../shared/config/env.js";
import type { Database } from "../../shared/database/create-database.js";
import type {
  Papel,
  StatusPedido,
} from "../../shared/database/generated/enums.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { hashPassword } from "../../shared/security/password.js";

let container: StartedTestContainer;
let database: Database;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const password = "integration-password";
const users = {
  patricia: {
    nome: "Patrícia Lins",
    email: "patricia@distrilux.test",
    papel: "VENDEDOR",
    codigoVendedor: "Patrícia Lins",
  },
  juliana: {
    nome: "Juliana Freitas",
    email: "juliana@distrilux.test",
    papel: "VENDEDOR",
    codigoVendedor: "Juliana Freitas",
  },
  fernanda: {
    nome: "Fernanda",
    email: "fernanda@distrilux.test",
    papel: "GERENTE",
    codigoVendedor: null,
  },
  sergio: {
    nome: "Sérgio",
    email: "sergio@distrilux.test",
    papel: "FINANCEIRO",
    codigoVendedor: null,
  },
  lucas: {
    nome: "Lucas",
    email: "lucas@distrilux.test",
    papel: "ADMINISTRADOR",
    codigoVendedor: null,
  },
} satisfies Record<
  string,
  { nome: string; email: string; papel: Papel; codigoVendedor: string | null }
>;
type UserKey = keyof typeof users;
const userIds = {} as Record<UserKey, string>;

type ClientCode = "C9001" | "C9002" | "C9101" | "C9201" | "L0001";
const clientIds = {} as Record<ClientCode, string>;

interface ListedOrder {
  id: string;
  numero: number;
  cliente: { id: string; codigoErp: string; razaoSocial: string };
  vendedor: { codigoVendedor: string; nome: string | null };
  criadoEm: string;
  status: StatusPedido;
  numeroErp: string | null;
  totalCentavos: number;
  criadoPor: { id: string; nome: string };
}

interface ListedPage {
  itens: ListedOrder[];
  total: number;
  pagina: number;
  tamanhoPagina: number;
}

async function signInAs(user: UserKey) {
  const agent = request.agent(app);
  await agent
    .post("/auth/login")
    .send({ email: users[user].email, senha: password })
    .expect(200);
  return agent;
}

async function list(
  user: UserKey,
  query: Record<string, string | number> = {},
): Promise<ListedPage> {
  const agent = await signInAs(user);
  const response = await agent.get("/pedidos").query(query).expect(200);
  return response.body as ListedPage;
}

function codesOf(page: ListedPage): string[] {
  return page.itens.map(({ cliente }) => cliente.codigoErp);
}

const clientDefaults = {
  cidade: "Recife",
  uf: "PE",
  segmento: "Construtora",
  limiteCreditoCentavos: 2_000_000,
  status: "ATIVO" as const,
  atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
};

// Orders of the clients in the main scenarios. The paging client has its own
// salesperson code, so it only shows up when a test asks for it.
const sameTime = new Date("2026-12-02T12:00:00.000Z");
const orders: {
  cliente: ClientCode;
  criadoPor: UserKey;
  status: StatusPedido;
  criadoEm: Date;
  numeroErp?: string;
  totalCentavos?: number;
}[] = [
  {
    cliente: "C9001",
    criadoPor: "patricia",
    status: "ENVIADO_AO_ERP",
    criadoEm: new Date("2026-12-01T09:00:00.000Z"),
    numeroErp: "70024",
    totalCentavos: 57_980,
  },
  // The manager's order for Patrícia's client (BACK-10 "done when").
  {
    cliente: "C9001",
    criadoPor: "fernanda",
    status: "RASCUNHO",
    criadoEm: sameTime,
  },
  {
    cliente: "C9002",
    criadoPor: "patricia",
    status: "RASCUNHO",
    criadoEm: sameTime,
  },
  {
    cliente: "C9101",
    criadoPor: "juliana",
    status: "RASCUNHO",
    criadoEm: new Date("2026-12-03T09:00:00.000Z"),
  },
  {
    cliente: "C9201",
    criadoPor: "fernanda",
    status: "ERRO_DE_ENVIO",
    criadoEm: new Date("2026-11-30T09:00:00.000Z"),
  },
];

describe("order list with PostgreSQL", () => {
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
    for (const [key, user] of Object.entries(users) as [
      UserKey,
      (typeof users)[UserKey],
    ][]) {
      const row = await database.usuario.create({
        data: { ...user, senhaHash },
      });
      userIds[key] = row.id;
    }

    const clients: {
      codigoErp: ClientCode;
      razaoSocial: string;
      cnpj: string;
      codigoVendedor: string;
    }[] = [
      {
        codigoErp: "C9001",
        razaoSocial: "Construtora Exemplo Ltda",
        cnpj: "11222333000181",
        codigoVendedor: "Patrícia Lins",
      },
      {
        codigoErp: "C9002",
        razaoSocial: "Elétrica 100% Ltda",
        cnpj: "22333444000155",
        codigoVendedor: "Patrícia Lins",
      },
      {
        codigoErp: "C9101",
        razaoSocial: "Cliente da Juliana",
        cnpj: "33444555000166",
        codigoVendedor: "Juliana Freitas",
      },
      {
        codigoErp: "C9201",
        razaoSocial: "Loja de Vendedor Sem Usuário",
        cnpj: "44555666000177",
        codigoVendedor: "Vendedor Antigo",
      },
      {
        codigoErp: "L0001",
        razaoSocial: "Loja Paginada",
        cnpj: "55666777000188",
        codigoVendedor: "Vendedor Paginado",
      },
    ];
    for (const client of clients) {
      const row = await database.cliente.create({
        data: { ...clientDefaults, ...client },
      });
      clientIds[client.codigoErp] = row.id;
    }

    for (const order of orders) {
      await database.pedido.create({
        data: {
          clienteId: clientIds[order.cliente],
          vendedorId: userIds[order.criadoPor],
          status: order.status,
          criadoEm: order.criadoEm,
          numeroErp: order.numeroErp ?? null,
          totalCentavos: order.totalCentavos ?? 0,
        },
      });
    }

    // 30 orders, one minute apart, for the paging.
    await database.pedido.createMany({
      data: Array.from({ length: 30 }, (_, index) => ({
        clienteId: clientIds.L0001,
        vendedorId: userIds.fernanda,
        status: "RASCUNHO" as const,
        totalCentavos: index,
        criadoEm: new Date(Date.UTC(2026, 10, 1, 12, index)),
      })),
    });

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
    // The order list never reads the ERP.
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

  describe("GET /pedidos", () => {
    it("lists Patrícia's portfolio, including the manager's order for C9001, newest first", async () => {
      const page = await list("patricia");

      expect(page.total).toBe(3);
      // The first two share a creation time, so their order depends on ids.
      expect(codesOf(page).slice(0, 2).sort()).toEqual(["C9001", "C9002"]);
      expect(codesOf(page)[2]).toBe("C9001");
      const managerOrder = page.itens.find(
        ({ criadoPor }) => criadoPor.id === userIds.fernanda,
      );
      expect(managerOrder).toMatchObject({
        cliente: { codigoErp: "C9001" },
        criadoPor: { nome: "Fernanda" },
        status: "RASCUNHO",
      });
    });

    it("orders by creation time, newest first, and ties by id ascending", async () => {
      const page = await list("patricia");

      const [first, second, third] = page.itens;
      expect(first?.criadoEm).toBe(sameTime.toISOString());
      expect(second?.criadoEm).toBe(sameTime.toISOString());
      expect((first?.id ?? "") < (second?.id ?? "")).toBe(true);
      expect(third).toMatchObject({
        cliente: { codigoErp: "C9001" },
        criadoEm: "2026-12-01T09:00:00.000Z",
      });
    });

    it("answers each item with the client, the salesperson, the creator, and the ERP number", async () => {
      const page = await list("patricia", { status: "ENVIADO_AO_ERP" });

      expect(page).toEqual({
        itens: [
          {
            id: expect.any(String) as string,
            numero: expect.any(Number) as number,
            cliente: {
              id: clientIds.C9001,
              codigoErp: "C9001",
              razaoSocial: "Construtora Exemplo Ltda",
            },
            vendedor: {
              codigoVendedor: "Patrícia Lins",
              nome: "Patrícia Lins",
            },
            criadoEm: "2026-12-01T09:00:00.000Z",
            status: "ENVIADO_AO_ERP",
            numeroErp: "70024",
            totalCentavos: 57_980,
            criadoPor: { id: userIds.patricia, nome: "Patrícia Lins" },
          },
        ],
        total: 1,
        pagina: 1,
        tamanhoPagina: 25,
      });
    });

    it("lists every portfolio for the manager and finance", async () => {
      const manager = await list("fernanda");
      const finance = await list("sergio");

      expect(manager.total).toBe(35);
      expect(finance.total).toBe(35);
      expect(codesOf(manager).slice(0, 5)).toEqual([
        "C9101",
        expect.stringMatching(/^C900[12]$/) as string,
        expect.stringMatching(/^C900[12]$/) as string,
        "C9001",
        "C9201",
      ]);
    });

    it("shows a null salesperson name when no active salesperson user has the code", async () => {
      const page = await list("fernanda", { cliente: "C9201" });

      expect(page.itens[0]?.vendedor).toEqual({
        codigoVendedor: "Vendedor Antigo",
        nome: null,
      });
    });

    it("filters the manager's list by salesperson", async () => {
      const page = await list("fernanda", { vendedor: "Juliana Freitas" });

      expect(codesOf(page)).toEqual(["C9101"]);
    });

    it("answers 403 to a salesperson who sends the salesperson filter", async () => {
      const agent = await signInAs("patricia");

      for (const vendedor of ["Patrícia Lins", "Juliana Freitas"]) {
        const response = await agent
          .get("/pedidos")
          .query({ vendedor })
          .expect(403);
        expect(response.headers["content-type"]).toMatch(
          /application\/problem\+json/,
        );
      }
    });

    it("answers 403 to the administrator", async () => {
      const agent = await signInAs("lucas");

      await agent.get("/pedidos").expect(403);
    });

    it("filters by status", async () => {
      const page = await list("patricia", { status: "RASCUNHO" });

      expect(page.total).toBe(2);
      expect(page.itens.every(({ status }) => status === "RASCUNHO")).toBe(
        true,
      );
    });

    it("searches the company name ignoring case", async () => {
      const page = await list("patricia", { cliente: "construtora" });

      expect(codesOf(page)).toEqual(["C9001", "C9001"]);
    });

    it("searches the ERP code", async () => {
      const page = await list("fernanda", { cliente: "c9101" });

      expect(codesOf(page)).toEqual(["C9101"]);
    });

    it("searches the CNPJ with punctuation", async () => {
      const page = await list("patricia", { cliente: "11.222.333/0001-81" });

      expect(codesOf(page)).toEqual(["C9001", "C9001"]);
    });

    it("matches % and _ as ordinary characters", async () => {
      expect(codesOf(await list("patricia", { cliente: "100%" }))).toEqual([
        "C9002",
      ]);
      expect(codesOf(await list("patricia", { cliente: "%" }))).toEqual([
        "C9002",
      ]);
      expect((await list("patricia", { cliente: "_" })).total).toBe(0);
    });

    it("filters by client id and gives an empty page for a client of another portfolio", async () => {
      const own = await list("patricia", { clienteId: clientIds.C9002 });
      const other = await list("patricia", { clienteId: clientIds.C9101 });

      expect(codesOf(own)).toEqual(["C9002"]);
      expect(other).toEqual({
        itens: [],
        total: 0,
        pagina: 1,
        tamanhoPagina: 25,
      });
    });

    it("combines the filters", async () => {
      const page = await list("fernanda", {
        vendedor: "Patrícia Lins",
        cliente: "C900",
        status: "RASCUNHO",
        clienteId: clientIds.C9001,
      });

      expect(page.total).toBe(1);
      expect(page.itens[0]?.criadoPor.id).toBe(userIds.fernanda);
    });

    it("treats a client search or a salesperson filter of only spaces as absent", async () => {
      expect((await list("patricia", { cliente: "  " })).total).toBe(3);
      expect((await list("patricia", { vendedor: "  " })).total).toBe(3);
      expect((await list("fernanda", { vendedor: "  " })).total).toBe(35);
    });

    it("pages 25 orders at a time in the database", async () => {
      const first = await list("fernanda", { vendedor: "Vendedor Paginado" });
      const second = await list("fernanda", {
        vendedor: "Vendedor Paginado",
        pagina: 2,
      });
      const past = await list("fernanda", {
        vendedor: "Vendedor Paginado",
        pagina: 3,
      });

      expect(first.itens).toHaveLength(25);
      expect(first.itens[0]?.totalCentavos).toBe(29);
      expect(second).toMatchObject({ total: 30, pagina: 2, tamanhoPagina: 25 });
      expect(second.itens.map(({ totalCentavos }) => totalCentavos)).toEqual([
        4, 3, 2, 1, 0,
      ]);
      expect(past).toEqual({
        itens: [],
        total: 30,
        pagina: 3,
        tamanhoPagina: 25,
      });
    });
  });

  describe("GET /pedidos/vendedores", () => {
    it("lists the portfolios that have orders to the manager", async () => {
      const agent = await signInAs("fernanda");

      const response = await agent.get("/pedidos/vendedores").expect(200);

      expect(response.body).toEqual([
        { codigoVendedor: "Juliana Freitas", nome: "Juliana Freitas" },
        { codigoVendedor: "Patrícia Lins", nome: "Patrícia Lins" },
        { codigoVendedor: "Vendedor Antigo", nome: null },
        { codigoVendedor: "Vendedor Paginado", nome: null },
      ]);
    });

    it("lists the same salespeople to finance", async () => {
      const agent = await signInAs("sergio");

      const response = await agent.get("/pedidos/vendedores").expect(200);

      expect(response.body).toHaveLength(4);
    });

    it.each(["patricia", "lucas"] as const)(
      "answers 403 to %s",
      async (user) => {
        const agent = await signInAs(user);

        await agent.get("/pedidos/vendedores").expect(403);
      },
    );
  });
});
