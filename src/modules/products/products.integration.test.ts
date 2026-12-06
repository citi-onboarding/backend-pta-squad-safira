import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Environment } from "../../shared/config/env.js";
import type { Database } from "../../shared/database/create-database.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { hashPassword } from "../../shared/security/password.js";

let container: StartedTestContainer;
let database: Database;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const password = "integration-password";
const email = "patricia@distrilux.com.br";

const productDefaults = {
  categoria: "Cabos",
  unidade: "un",
  precoTabelaCentavos: 1_000,
  ativo: true,
  atualizadoNoErpEm: new Date("2026-11-27T10:00:00Z"),
};

async function search(query: Record<string, string>) {
  const agent = request.agent(app);
  await agent.post("/auth/login").send({ email, senha: password }).expect(200);
  const response = await agent.get("/produtos").query(query).expect(200);
  return response.body as {
    itens: { codigoErp: string }[];
    total: number;
    pagina: number;
    tamanhoPagina: number;
  };
}

function codes(page: { itens: { codigoErp: string }[] }): string[] {
  return page.itens.map(({ codigoErp }) => codigoErp);
}

describe("product search with PostgreSQL", () => {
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

    await database.usuario.create({
      data: {
        nome: "Patrícia",
        email,
        senhaHash: await hashPassword(password),
        papel: "VENDEDOR",
        codigoVendedor: "Patrícia Lins",
      },
    });
    await database.produto.createMany({
      data: [
        {
          ...productDefaults,
          codigoErp: "P9001",
          descricao: "Cabo flexível 2,5 mm² 100 m",
          unidade: "rolo",
          precoTabelaCentavos: 28_990,
        },
        {
          ...productDefaults,
          codigoErp: "P9002",
          descricao: "Disjuntor bipolar 32 A",
          categoria: "Proteção",
          precoTabelaCentavos: 4_750,
        },
        {
          ...productDefaults,
          codigoErp: "P9050",
          descricao: "Cabo rígido fora de linha",
          ativo: false,
        },
        {
          ...productDefaults,
          codigoErp: "P9051",
          descricao: "Fita isolante 10% mais longa",
        },
        { ...productDefaults, codigoErp: "PX_1", descricao: "Plugue macho" },
        ...Array.from({ length: 21 }, (_, index) => ({
          ...productDefaults,
          codigoErp: `L${String(index + 1).padStart(3, "0")}`,
          descricao: `Lote de lâmpadas ${String(index + 1).padStart(2, "0")}`,
        })),
      ],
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

  it("finds an active product by part of the description in another letter case", async () => {
    expect(codes(await search({ busca: "CABO FLEX" }))).toEqual(["P9001"]);
  });

  it("finds an active product by its ERP code", async () => {
    expect(codes(await search({ busca: "p9002" }))).toEqual(["P9002"]);
  });

  it("never returns an inactive product", async () => {
    expect(codes(await search({ busca: "cabo" }))).toEqual(["P9001"]);
    expect((await search({ busca: "P9050" })).total).toBe(0);
  });

  it("treats % and _ as plain characters", async () => {
    expect(codes(await search({ busca: "%" }))).toEqual(["P9051"]);
    expect(codes(await search({ busca: "_" }))).toEqual(["PX_1"]);
  });

  it("pages 20 products at a time, ordered by description", async () => {
    const first = await search({ busca: "lote" });
    const second = await search({ busca: "lote", pagina: "2" });

    expect(first).toMatchObject({ total: 21, pagina: 1, tamanhoPagina: 20 });
    expect(codes(first)).toHaveLength(20);
    expect(codes(first)[0]).toBe("L001");
    expect(codes(second)).toEqual(["L021"]);
  });

  it("lists every active product without a term", async () => {
    expect((await search({})).total).toBe(25);
  });
});
