import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";

import { PrismaPg } from "@prisma/adapter-pg";
import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { PrismaClient } from "../../shared/database/generated/client.js";
import {
  hashPassword,
  verifyPassword,
} from "../../shared/security/password.js";

const input = {
  ADMIN_NAME: "Lucas Moura",
  ADMIN_EMAIL: "lucas@distrilux.test",
  ADMIN_PASSWORD: "synthetic-bootstrap-password",
};
const refusal =
  "Já existe um administrador ativo. Crie os outros pela tela de usuários.";
const emailConflict =
  /(?=.*e-?mail)(?=.*(?:já|em uso|cadastrad|pertence|duplicad))/is;
const commandPath = "prisma/create-admin.ts";

interface CommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

let container: StartedTestContainer;
let databaseUrl: string;
let database: PrismaClient;

function startCreateAdmin(overrides: NodeJS.ProcessEnv = {}) {
  const child = spawn(process.execPath, ["--import", "tsx", commandPath], {
    cwd: process.cwd(),
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: databaseUrl,
      ...input,
      ...overrides,
    },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 20_000,
  });
  let stdout = "";
  let stderr = "";
  const password = overrides.ADMIN_PASSWORD ?? input.ADMIN_PASSWORD;
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });

  const result = new Promise<CommandResult>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (exitCode) => {
      if (!existsSync(commandPath)) {
        reject(
          new Error(
            `The command entry point ${commandPath} does not exist yet.`,
          ),
        );
        return;
      }
      if (
        password &&
        (stdout.includes(password) || stderr.includes(password))
      ) {
        reject(new Error("The command disclosed the password in its output."));
        return;
      }
      resolve({ exitCode, stdout, stderr });
    });
  });
  return { child, result };
}

function runCreateAdmin(overrides: NodeJS.ProcessEnv = {}) {
  return startCreateAdmin(overrides).result;
}

function outputOf({ stdout, stderr }: CommandResult): string {
  return `${stdout}\n${stderr}`.trim();
}

describe("first administrator command with PostgreSQL", () => {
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
    databaseUrl = `postgresql://postgres:postgres@${container.getHost()}:${String(container.getMappedPort(5432))}/integration`;
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: "pipe",
      },
    );
    database = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
  });

  beforeEach(async () => {
    await database.usuario.deleteMany();
  });

  afterAll(async () => {
    try {
      await database?.$disconnect();
    } finally {
      await container?.stop();
    }
  });

  it("creates the first active administrator with a verifiable password and no secrets in process output", async () => {
    const result = await runCreateAdmin();

    expect(result.exitCode).toBe(0);
    const created = await database.usuario.findUniqueOrThrow({
      where: { email: input.ADMIN_EMAIL },
    });
    expect(created).toMatchObject({
      nome: input.ADMIN_NAME,
      email: input.ADMIN_EMAIL,
      papel: "ADMINISTRADOR",
      ativo: true,
      codigoVendedor: null,
    });
    await expect(
      verifyPassword(created.senhaHash, input.ADMIN_PASSWORD),
    ).resolves.toBe(true);
    await expect(database.usuario.count()).resolves.toBe(1);
    const output = outputOf(result);
    expect(output).toContain(input.ADMIN_NAME);
    expect(output).toContain(input.ADMIN_EMAIL);
    expect(output.includes(created.senhaHash)).toBe(false);
  });

  it("stores and reports the trimmed name and normalized email", async () => {
    const result = await runCreateAdmin({
      ADMIN_NAME: "  Lucas Moura  ",
      ADMIN_EMAIL: "  Lucas@DISTRILUX.TEST  ",
    });

    expect(result.exitCode).toBe(0);
    await expect(
      database.usuario.findUnique({ where: { email: input.ADMIN_EMAIL } }),
    ).resolves.toMatchObject({ nome: input.ADMIN_NAME });
    const output = outputOf(result);
    expect(output).toContain(input.ADMIN_NAME);
    expect(output).toContain(input.ADMIN_EMAIL);
    expect(output).not.toContain("  Lucas Moura  ");
    expect(output).not.toContain("Lucas@DISTRILUX.TEST");
  });

  it("refuses to run again with the exact message and preserves the active administrator's password", async () => {
    const originalPassword = "synthetic-original-password";
    const existing = await database.usuario.create({
      data: {
        nome: input.ADMIN_NAME,
        email: input.ADMIN_EMAIL,
        senhaHash: await hashPassword(originalPassword),
        papel: "ADMINISTRADOR",
      },
    });

    const result = await runCreateAdmin();

    expect(result.exitCode).toBe(1);
    const output = outputOf(result);
    expect(output.includes(existing.senhaHash)).toBe(false);
    expect(output).toBe(refusal);
    const stored = await database.usuario.findUniqueOrThrow({
      where: { id: existing.id },
    });
    expect(stored).toEqual(existing);
    await expect(database.usuario.count()).resolves.toBe(1);
    await expect(
      verifyPassword(stored.senhaHash, originalPassword),
    ).resolves.toBe(true);
  });

  it("creates an active administrator when the existing administrator is inactive", async () => {
    const existing = await database.usuario.create({
      data: {
        nome: "Lígia Ramos",
        email: "ligia@distrilux.test",
        senhaHash: await hashPassword("synthetic-inactive-password"),
        papel: "ADMINISTRADOR",
        ativo: false,
      },
    });

    const result = await runCreateAdmin();

    expect(result.exitCode).toBe(0);
    await expect(
      database.usuario.findUnique({ where: { id: existing.id } }),
    ).resolves.toEqual(existing);
    await expect(
      database.usuario.findMany({ where: { ativo: true } }),
    ).resolves.toEqual([
      expect.objectContaining({
        email: input.ADMIN_EMAIL,
        papel: "ADMINISTRADOR",
      }),
    ]);
    await expect(database.usuario.count()).resolves.toBe(2);
  });

  it("refuses an email already registered to an inactive user in another role", async () => {
    const existing = await database.usuario.create({
      data: {
        nome: "Lígia Ramos",
        email: input.ADMIN_EMAIL,
        senhaHash: await hashPassword("synthetic-existing-password"),
        papel: "FINANCEIRO",
        ativo: false,
      },
    });

    const result = await runCreateAdmin({
      ADMIN_EMAIL: "  LUCAS@DISTRILUX.TEST  ",
    });

    expect(result.exitCode).toBe(1);
    expect(outputOf(result)).toMatch(emailConflict);
    await expect(database.usuario.findMany()).resolves.toEqual([existing]);
  });

  it("reports an email conflict when another user claims the email after the command's lookup", async () => {
    const senhaHash = await hashPassword("synthetic-competing-password");
    const { winner, result } = await database.$transaction(
      async (transaction) => {
        // Let the command run its checks, then hold its insert until the competing email is committed.
        await transaction.$executeRaw`LOCK TABLE "Usuario" IN SHARE ROW EXCLUSIVE MODE`;
        const command = startCreateAdmin();
        let commandExited = false;
        try {
          await Promise.race([
            command.result
              .finally(() => {
                commandExited = true;
              })
              .then(() => {
                throw new Error(
                  "The command exited before attempting to insert the administrator.",
                );
              }),
            vi.waitFor(
              async () => {
                if (commandExited) return;
                const [lock] = await transaction.$queryRaw<
                  { waiting: boolean }[]
                >`
              SELECT EXISTS (
                SELECT FROM pg_locks
                WHERE relation = '"Usuario"'::regclass
                  AND mode = 'RowExclusiveLock' AND NOT granted
              ) AS waiting`;
                expect(lock?.waiting).toBe(true);
              },
              { timeout: 5_000 },
            ),
          ]);
          const winner = await transaction.usuario.create({
            data: {
              nome: "Lígia Ramos",
              email: input.ADMIN_EMAIL,
              senhaHash,
              papel: "FINANCEIRO",
            },
          });
          return { winner, result: command.result };
        } catch (error) {
          command.child.kill();
          throw error;
        }
      },
      { timeout: 10_000 },
    );

    const outcome = await result;
    expect(outcome.exitCode).toBe(1);
    expect(outputOf(outcome)).toMatch(emailConflict);
    await expect(database.usuario.findMany()).resolves.toEqual([winner]);
  });

  it("names the error code when the migrations were not applied", async () => {
    await database.$executeRawUnsafe("DROP DATABASE IF EXISTS sem_migrations");
    await database.$executeRawUnsafe("CREATE DATABASE sem_migrations");
    const result = await runCreateAdmin({
      DATABASE_URL: databaseUrl.replace(/\/integration$/, "/sem_migrations"),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("se as migrations foram aplicadas");
    expect(result.stderr).toMatch(/Código do erro: \S+/);
    expect(outputOf(result)).not.toContain(input.ADMIN_PASSWORD);
  });

  it("creates only one active administrator when two commands start together", async () => {
    const results = await Promise.all([
      runCreateAdmin(),
      runCreateAdmin({
        ADMIN_NAME: "Lígia Ramos",
        ADMIN_EMAIL: "ligia@distrilux.test",
      }),
    ]);

    expect(results.map(({ exitCode }) => exitCode)).toEqual(
      expect.arrayContaining([0, 1]),
    );
    expect(
      results.filter(({ exitCode }) => exitCode === 1).map(outputOf),
    ).toEqual([refusal]);
    await expect(database.usuario.findMany()).resolves.toEqual([
      expect.objectContaining({ papel: "ADMINISTRADOR", ativo: true }),
    ]);
  });

  it.each(["DATABASE_URL", "ADMIN_NAME", "ADMIN_EMAIL", "ADMIN_PASSWORD"])(
    "exits with code 1 and identifies the missing %s variable",
    async (variable) => {
      const result = await runCreateAdmin({ [variable]: undefined });

      expect(result.exitCode).toBe(1);
      expect(outputOf(result)).toContain(variable);
      await expect(database.usuario.count()).resolves.toBe(0);
    },
  );

  it.each([
    [
      "a short password",
      { ADMIN_PASSWORD: "1234567" },
      /senha|ADMIN_PASSWORD/i,
    ],
    [
      "an invalid email",
      { ADMIN_EMAIL: "not-an-email" },
      /e-mail|email|ADMIN_EMAIL/i,
    ],
    ["a blank name", { ADMIN_NAME: "   " }, /nome|ADMIN_NAME/i],
  ] as const)(
    "exits with code 1 and explains %s",
    async (_name, overrides, message) => {
      const result = await runCreateAdmin(overrides);

      expect(result.exitCode).toBe(1);
      expect(outputOf(result)).toMatch(message);
      await expect(database.usuario.count()).resolves.toBe(0);
    },
  );
});
