import { execFileSync } from "node:child_process";

import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Environment } from "../../shared/config/env.js";
import type { Database } from "../../shared/database/create-database.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { hashPassword } from "../../shared/security/password.js";
import {
  erpSalespeopleSchema,
  USER_PROBLEM_STATUS,
  USER_PROBLEM_TYPES,
} from "./users.schemas.js";

let container: StartedTestContainer;
let database: Database;
let app: ReturnType<(typeof import("../../app/create-app.js"))["createApp"]>;

const admin = { email: "lucas@distrilux.test", senha: "admin-password" };
const blankSalespersonCodes = ["", "  "];
const erpSalespersonNames = [
  "Bruna Dias",
  "Álvaro Nunes",
  "Álvaro Nunes",
  "Célia Rocha",
  "Davi Neves",
  "Érica Luz",
  "Murilo Prado",
  "V02",
  "V03",
  "V04",
  "V05",
  "V20",
];

async function signInAsAdmin(testApp = app) {
  const agent = request.agent(testApp);
  await agent.post("/auth/login").send(admin).expect(200);
  return agent;
}

async function createUserManagementFixture(databaseName: string) {
  const databaseUrl = `postgresql://postgres:postgres@${container.getHost()}:${String(container.getMappedPort(5432))}/${databaseName}`;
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
  const database = createDatabase(databaseUrl);
  await database.usuario.create({
    data: {
      nome: "Lucas",
      email: admin.email,
      senhaHash: await hashPassword(admin.senha),
      papel: "ADMINISTRADOR",
    },
  });
  const environment: Environment = {
    NODE_ENV: "test",
    SERVER_HOST: "0.0.0.0",
    SERVER_PORT: 3001,
    LOG_LEVEL: "silent",
    CORS_ORIGINS: "http://localhost:5173",
    DATABASE_URL: databaseUrl,
    ERP_API_URL: "https://erp.example.com",
    ERP_API_KEY: "erp-test-key",
    SESSION_SECRET: "a-test-secret-that-is-long-enough-for-hs256",
    TRUST_PROXY: 0,
    corsOrigins: ["http://localhost:5173"],
  };
  // These tests sign in more than 10 times a minute; the 10-attempt limit
  // itself is covered by the auth router tests.
  const app = createApp({
    database,
    environment,
    erpClient: {} as ErpClient,
    signInAttemptsPerMinute: 1000,
  });
  return { database, app };
}

async function createErpClients(
  database: Database,
  salespersonNames: string[],
) {
  await database.cliente.createMany({
    data: salespersonNames.map((codigoVendedor, index) => ({
      codigoErp: `C90${String(index)}`,
      razaoSocial: `Cliente de teste ${String(index)}`,
      cnpj: String(11_111_111_000_100 + index),
      cidade: "Recife",
      uf: "PE",
      segmento: "Revenda",
      codigoVendedor,
      limiteCreditoCentavos: 100_000,
      status: "ATIVO" as const,
      atualizadoNoErpEm: new Date("2026-11-01T09:00:00.000Z"),
    })),
  });
}

describe("user management with PostgreSQL", () => {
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
    ({ database, app } = await createUserManagementFixture("integration"));
    // Clients synced from the ERP; a salesperson code must be one of their
    // salespeople.
    await createErpClients(database, erpSalespersonNames);
  });

  afterAll(async () => {
    await database.$disconnect();
    await container.stop();
  });

  it("returns an empty ERP salesperson list when no clients are synchronized", async () => {
    const databaseName = "integration_no_clients";
    const created = await container.exec([
      "createdb",
      "-U",
      "postgres",
      databaseName,
    ]);
    expect(created.exitCode, created.output).toBe(0);

    const fixture = await createUserManagementFixture(databaseName);
    try {
      await expect(fixture.database.cliente.count()).resolves.toBe(0);
      const agent = await signInAsAdmin(fixture.app);

      await agent.get("/users/vendedores-erp").expect(200, []);
    } finally {
      await fixture.database.$disconnect();
    }
  });

  it.each([
    [
      "empty and whitespace-only",
      "integration_blank_names",
      blankSalespersonCodes,
    ],
    ["whitespace-only", "integration_whitespace_names", ["  "]],
  ] as const)(
    "excludes %s ERP salesperson names",
    async (_description, databaseName, blankNames) => {
      const created = await container.exec([
        "createdb",
        "-U",
        "postgres",
        databaseName,
      ]);
      expect(created.exitCode, created.output).toBe(0);

      const fixture = await createUserManagementFixture(databaseName);
      try {
        await createErpClients(fixture.database, [
          "Álvaro Nunes",
          ...blankNames,
        ]);
        const agent = await signInAsAdmin(fixture.app);

        const response = await agent.get("/users/vendedores-erp");

        expect(response.status, JSON.stringify(response.body)).toBe(200);
        expect(response.body).toEqual([
          { codigoVendedor: "Álvaro Nunes", usuario: null },
        ]);
      } finally {
        await fixture.database.$disconnect();
      }
    },
  );

  it("lists distinct ERP names in Portuguese order with their current occupants", async () => {
    const agent = await signInAsAdmin();
    const senhaHash = await hashPassword("synthetic-password");
    const [active, inactive, former] = await Promise.all(
      [
        { nome: "Álvaro Nunes", email: "alvaro@distrilux.test", ativo: true },
        { nome: "Célia Rocha", email: "celia@distrilux.test", ativo: false },
        { nome: "Érica Luz", email: "erica@distrilux.test", ativo: true },
      ].map(({ nome, email, ativo }) =>
        database.usuario.create({
          data: {
            nome,
            email,
            ativo,
            senhaHash,
            papel: "VENDEDOR",
            codigoVendedor: nome,
          },
          select: { id: true, nome: true, ativo: true, papel: true },
        }),
      ),
    );
    if (!active || !inactive || !former) {
      throw new Error("The three salesperson fixtures must be created.");
    }

    await agent
      .patch(`/users/${former.id}`)
      .send({ papel: "GERENTE" })
      .expect(200);

    const response = await agent.get("/users/vendedores-erp");
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const salespeople = erpSalespeopleSchema.parse(response.body);

    expect(salespeople.map(({ codigoVendedor }) => codigoVendedor)).toEqual([
      "Álvaro Nunes",
      "Bruna Dias",
      "Célia Rocha",
      "Davi Neves",
      "Érica Luz",
      "Murilo Prado",
      "V02",
      "V03",
      "V04",
      "V05",
      "V20",
    ]);
    expect(salespeople).toEqual(
      expect.arrayContaining([
        { codigoVendedor: "Álvaro Nunes", usuario: active },
        { codigoVendedor: "Bruna Dias", usuario: null },
        {
          codigoVendedor: "Célia Rocha",
          usuario: inactive,
        },
        {
          codigoVendedor: "Érica Luz",
          usuario: { ...former, papel: "GERENTE" },
        },
      ]),
    );
  });

  it("rejects a name occupied by an inactive salesperson and preserves its assignment", async () => {
    const agent = await signInAsAdmin();
    const codigoVendedor = "Davi Neves";
    const owner = await database.usuario.create({
      data: {
        nome: codigoVendedor,
        email: "davi@distrilux.test",
        senhaHash: await hashPassword("synthetic-password"),
        papel: "VENDEDOR",
        ativo: false,
        codigoVendedor,
      },
    });
    const email = "paulo@distrilux.test";

    const response = await agent
      .post("/users")
      .send({
        nome: "Paulo Reis",
        email,
        senha: "synthetic-password",
        papel: "VENDEDOR",
        codigoVendedor,
      })
      .expect(409);

    expect(response.body).toMatchObject({
      status: 409,
      type: USER_PROBLEM_TYPES.VENDEDOR_JA_LIGADO,
      codigo: "VENDEDOR_JA_LIGADO",
    });
    await expect(
      database.usuario.findUnique({ where: { codigoVendedor } }),
    ).resolves.toEqual(owner);
    await expect(
      database.usuario.findUnique({ where: { email } }),
    ).resolves.toBeNull();
  });

  it("creates a user who can then sign in, and stores only a hash", async () => {
    const agent = await signInAsAdmin();

    await agent
      .post("/users")
      .send({
        nome: "Juliana",
        email: "juliana@distrilux.com.br",
        senha: "juliana-password",
        papel: "VENDEDOR",
        codigoVendedor: "V02",
      })
      .expect(201);

    const stored = await database.usuario.findUniqueOrThrow({
      where: { email: "juliana@distrilux.com.br" },
    });
    expect(stored.senhaHash.startsWith("$argon2id$")).toBe(true);
    await request(app)
      .post("/auth/login")
      .send({ email: "juliana@distrilux.com.br", senha: "juliana-password" })
      .expect(200);
  });

  it.each(blankSalespersonCodes)(
    "rejects creating a salesperson with a blank code of %j",
    async (codigoVendedor) => {
      const agent = await signInAsAdmin();
      const codigo = "VENDEDOR_SEM_CODIGO";
      const problem = USER_PROBLEM_STATUS[codigo];
      const email = `blank-code-${String(codigoVendedor.length)}@distrilux.test`;

      const response = await agent
        .post("/users")
        .send({
          nome: "Vendedor de teste",
          email,
          senha: "synthetic-password",
          papel: "VENDEDOR",
          codigoVendedor,
        })
        .expect("Content-Type", /application\/problem\+json/)
        .expect(problem.status);

      expect(response.body).toMatchObject({ ...problem, codigo });
      await expect(
        database.usuario.findUnique({ where: { email } }),
      ).resolves.toBeNull();
    },
  );

  it.each(blankSalespersonCodes)(
    "rejects replacing a salesperson code with a blank value of %j",
    async (codigoVendedor) => {
      const agent = await signInAsAdmin();
      const codigo = "VENDEDOR_SEM_CODIGO";
      const problem = USER_PROBLEM_STATUS[codigo];
      const seller = await database.usuario.create({
        data: {
          nome: "Vendedor de teste",
          email: "blank-code-update@distrilux.test",
          senhaHash: await hashPassword("synthetic-password"),
          papel: "VENDEDOR",
          codigoVendedor: "Bruna Dias",
        },
      });
      const where = { id: seller.id };

      try {
        const response = await agent
          .patch(`/users/${seller.id}`)
          .send({ codigoVendedor })
          .expect("Content-Type", /application\/problem\+json/)
          .expect(problem.status);

        expect(response.body).toMatchObject({ ...problem, codigo });
        await expect(database.usuario.findUnique({ where })).resolves.toEqual(
          seller,
        );
      } finally {
        await database.usuario.delete({ where });
      }
    },
  );

  it("responds 409 for a repeated email or salesperson code", async () => {
    const agent = await signInAsAdmin();
    const seller = {
      nome: "Marcos",
      email: "marcos@distrilux.com.br",
      senha: "marcos-password",
      papel: "VENDEDOR",
      codigoVendedor: "V03",
    };
    await agent.post("/users").send(seller).expect(201);

    await agent.post("/users").send(seller).expect(409);
    await agent
      .post("/users")
      .send({ ...seller, email: "outro@distrilux.com.br" })
      .expect(409);
  });

  it("deactivates a user, who can no longer sign in", async () => {
    const agent = await signInAsAdmin();
    const created = await agent
      .post("/users")
      .send({
        nome: "Carla",
        email: "carla@distrilux.com.br",
        senha: "carla-password",
        papel: "VENDEDOR",
        codigoVendedor: "V04",
      })
      .expect(201);

    const updated = await agent
      .patch(`/users/${String(created.body.id)}`)
      .send({ ativo: false })
      .expect(200);
    expect(updated.body).toMatchObject({
      ativo: false,
      papel: "VENDEDOR",
      codigoVendedor: "V04",
    });

    await request(app)
      .post("/auth/login")
      .send({ email: "carla@distrilux.com.br", senha: "carla-password" })
      .expect(401);
  });

  it("applies a role change on the user's next request", async () => {
    const agent = await signInAsAdmin();
    const created = await agent
      .post("/users")
      .send({
        nome: "Sérgio",
        email: "sergio@distrilux.com.br",
        senha: "sergio-password",
        papel: "FINANCEIRO",
      })
      .expect(201);
    const sergio = request.agent(app);
    await sergio
      .post("/auth/login")
      .send({ email: "sergio@distrilux.com.br", senha: "sergio-password" })
      .expect(200);
    await sergio.get("/users").expect(403);

    await agent
      .patch(`/users/${String(created.body.id)}`)
      .send({ papel: "ADMINISTRADOR" })
      .expect(200);

    await sergio.get("/users").expect(200);
  });

  it("resets a password so only the new one works", async () => {
    const agent = await signInAsAdmin();
    const created = await agent
      .post("/users")
      .send({
        nome: "Rodrigo",
        email: "rodrigo@distrilux.com.br",
        senha: "old-password",
        papel: "VENDEDOR",
        codigoVendedor: "V05",
      })
      .expect(201);

    await agent
      .post(`/users/${String(created.body.id)}/redefinir-senha`)
      .send({ senha: "new-password" })
      .expect(204);

    await request(app)
      .post("/auth/login")
      .send({ email: "rodrigo@distrilux.com.br", senha: "old-password" })
      .expect(401);
    await request(app)
      .post("/auth/login")
      .send({ email: "rodrigo@distrilux.com.br", senha: "new-password" })
      .expect(200);
  });

  it("lets an administrator create another administrator who can manage users", async () => {
    const agent = await signInAsAdmin();
    await agent
      .post("/users")
      .send({
        nome: "Ana",
        email: "ana@distrilux.com.br",
        senha: "ana-password",
        papel: "ADMINISTRADOR",
      })
      .expect(201);

    const ana = request.agent(app);
    await ana
      .post("/auth/login")
      .send({ email: "ana@distrilux.com.br", senha: "ana-password" })
      .expect(200);
    await ana.get("/users").expect(200);
  });

  it("stores the email in lowercase, and the user signs in with any letter case", async () => {
    const agent = await signInAsAdmin();

    const created = await agent
      .post("/users")
      .send({
        nome: "Beatriz",
        email: "  Beatriz@Distrilux.COM.br ",
        senha: "beatriz-password",
        papel: "GERENTE",
      })
      .expect(201);

    expect(created.body.email).toBe("beatriz@distrilux.com.br");
    await agent
      .post("/users")
      .send({
        nome: "Beatriz 2",
        email: "beatriz@distrilux.com.br",
        senha: "beatriz-password",
        papel: "GERENTE",
      })
      .expect(409);
    await request(app)
      .post("/auth/login")
      .send({ email: "BEATRIZ@distrilux.com.br", senha: "beatriz-password" })
      .expect(200);
  });

  it("creates one user and returns EMAIL_JA_CADASTRADO when two requests claim the same email", async () => {
    const agent = await signInAsAdmin();
    const user = {
      nome: "Daniel",
      email: "daniel@distrilux.test",
      senha: "daniel-password",
      papel: "FINANCEIRO",
    };

    const responses = await Promise.all([
      agent.post("/users").send(user),
      agent.post("/users").send(user),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    expect(
      responses.find((response) => response.status === 409)?.body,
    ).toMatchObject({
      status: 409,
      type: USER_PROBLEM_TYPES.EMAIL_JA_CADASTRADO,
      codigo: "EMAIL_JA_CADASTRADO",
    });
    await expect(
      database.usuario.count({ where: { email: user.email } }),
    ).resolves.toBe(1);
  });

  it("creates one user and returns VENDEDOR_JA_LIGADO when two requests claim the same ERP name", async () => {
    const agent = await signInAsAdmin();
    const codigoVendedor = "Murilo Prado";
    const emails = ["mateus@distrilux.test", "guilherme@distrilux.test"];

    const responses = await Promise.all(
      emails.map((email) =>
        agent.post("/users").send({
          nome: "Vendedor de teste",
          email,
          senha: "synthetic-password",
          papel: "VENDEDOR",
          codigoVendedor,
        }),
      ),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    expect(
      responses.find((response) => response.status === 409)?.body,
    ).toMatchObject({
      status: 409,
      type: USER_PROBLEM_TYPES.VENDEDOR_JA_LIGADO,
      codigo: "VENDEDOR_JA_LIGADO",
    });
    const users = await database.usuario.findMany({
      where: { email: { in: emails } },
    });
    expect(users).toEqual([expect.objectContaining({ codigoVendedor })]);
  });

  it("rejects passwords shorter than 8 characters", async () => {
    const agent = await signInAsAdmin();

    await agent
      .post("/users")
      .send({
        nome: "Eva",
        email: "eva@distrilux.com.br",
        senha: "1234567",
        papel: "GERENTE",
      })
      .expect(400);
    const created = await agent
      .post("/users")
      .send({
        nome: "Eva",
        email: "eva@distrilux.com.br",
        senha: "eva-password",
        papel: "GERENTE",
      })
      .expect(201);
    await agent
      .post(`/users/${String(created.body.id)}/redefinir-senha`)
      .send({ senha: "1234567" })
      .expect(400);
  });

  it("requires a free salesperson code to turn a user into a salesperson", async () => {
    const agent = await signInAsAdmin();
    const created = await agent
      .post("/users")
      .send({
        nome: "Fábio",
        email: "fabio@distrilux.com.br",
        senha: "fabio-password",
        papel: "GERENTE",
      })
      .expect(201);
    const id = String(created.body.id);

    await agent.patch(`/users/${id}`).send({ papel: "VENDEDOR" }).expect(400);
    await agent
      .patch(`/users/${id}`)
      .send({ papel: "VENDEDOR", codigoVendedor: "V02" })
      .expect(409);
    const updated = await agent
      .patch(`/users/${id}`)
      .send({ papel: "VENDEDOR", codigoVendedor: "V20" })
      .expect(200);

    expect(updated.body).toMatchObject({
      papel: "VENDEDOR",
      codigoVendedor: "V20",
    });
    const left = await agent
      .patch(`/users/${id}`)
      .send({ papel: "GERENTE" })
      .expect(200);
    expect(left.body.codigoVendedor).toBe("V20");
  });

  it("responds 422 for a salesperson name that no client has and creates nothing", async () => {
    const agent = await signInAsAdmin();
    const before = await database.usuario.count();

    await agent
      .post("/users")
      .send({
        nome: "Vendedor sem cliente",
        email: "vendedor.sem.cliente@distrilux.com.br",
        senha: "initial-password",
        papel: "VENDEDOR",
        codigoVendedor: "Nome que nenhum cliente tem",
      })
      .expect(422);
    await expect(database.usuario.count()).resolves.toBe(before);
  });

  it("keeps one active administrator when the last two deactivate each other at the same time", async () => {
    const senha = "admin-password";
    const senhaHash = await hashPassword(senha);

    // A few rounds, so the two requests really overlap at least once.
    for (const round of [1, 2, 3]) {
      const [first, second] = await Promise.all(
        ["a", "b"].map((suffix) =>
          database.usuario.create({
            data: {
              nome: `Admin ${suffix}${String(round)}`,
              email: `admin-${suffix}${String(round)}@distrilux.com.br`,
              senhaHash,
              papel: "ADMINISTRADOR",
            },
          }),
        ),
      );
      if (first === undefined || second === undefined) {
        throw new Error("Both administrators must be created.");
      }
      await database.usuario.updateMany({
        where: {
          papel: "ADMINISTRADOR",
          id: { notIn: [first.id, second.id] },
        },
        data: { ativo: false },
      });
      const firstAgent = request.agent(app);
      const secondAgent = request.agent(app);
      await firstAgent
        .post("/auth/login")
        .send({ email: first.email, senha })
        .expect(200);
      await secondAgent
        .post("/auth/login")
        .send({ email: second.email, senha })
        .expect(200);

      const responses = await Promise.all([
        firstAgent.patch(`/users/${second.id}`).send({ ativo: false }),
        secondAgent.patch(`/users/${first.id}`).send({ ativo: false }),
      ]);

      const statuses = responses.map((response) => response.status).sort();
      expect(statuses[0]).toBe(200);
      // The refused request answers 409, or 401 when its author was already
      // deactivated by the other request.
      expect([401, 409]).toContain(statuses[1]);
      await expect(
        database.usuario.count({
          where: { papel: "ADMINISTRADOR", ativo: true },
        }),
      ).resolves.toBe(1);
    }

    await database.usuario.update({
      where: { email: admin.email },
      data: { ativo: true },
    });
  });

  // Runs last: it leaves Lucas as the only active administrator.
  it("keeps at least one active administrator", async () => {
    await database.usuario.updateMany({
      where: { papel: "ADMINISTRADOR", NOT: { email: admin.email } },
      data: { ativo: false },
    });
    const agent = await signInAsAdmin();
    const lucas = await database.usuario.findUniqueOrThrow({
      where: { email: admin.email },
    });

    await agent.patch(`/users/${lucas.id}`).send({ ativo: false }).expect(409);
    await agent
      .patch(`/users/${lucas.id}`)
      .send({ papel: "GERENTE" })
      .expect(409);
    await agent.get("/users").expect(200);
  });
});
