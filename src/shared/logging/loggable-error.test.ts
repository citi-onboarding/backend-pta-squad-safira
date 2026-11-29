import { stdSerializers } from "pino";
import { describe, expect, it } from "vitest";

import { Prisma } from "../database/generated/client.js";
import { loggableError } from "./loggable-error.js";

const clientVersion = "7.0.0";

// What pino writes for the err key.
function written(error: unknown): string {
  return JSON.stringify(stdSerializers.err(error as Error));
}
const cnpj = "11222333000181";

function validationError() {
  return new Prisma.PrismaClientValidationError(
    `Invalid \`prisma.cliente.findMany()\` invocation:\n\n{\n  where: {\n    razaoSocial: {\n      contains: "${cnpj}",\n      mode: "bogus"\n    }\n  }\n}\n\nInvalid value for argument \`mode\`. Expected QueryMode.`,
    { clientVersion },
  );
}

describe("loggableError", () => {
  it("keeps the type and the stack frames of a database error, without its message or query values", () => {
    const logged = loggableError(validationError());

    expect(logged).toMatchObject({ type: "PrismaClientValidationError" });
    expect(written(logged)).not.toContain(cnpj);
    expect(written(logged)).not.toContain("Invalid value");
    expect((logged as { stack: string }).stack).toMatch(/^\s+at /);
  });

  it("keeps the code of a known database request error", () => {
    const logged = loggableError(
      new Prisma.PrismaClientKnownRequestError(
        `Unique constraint failed on the value ${cnpj}`,
        { code: "P2002", clientVersion },
      ),
    );

    expect(logged).toMatchObject({
      type: "PrismaClientKnownRequestError",
      code: "P2002",
    });
    expect(written(logged)).not.toContain(cnpj);
  });

  it("keeps the code of a database initialization error", () => {
    const logged = loggableError(
      new Prisma.PrismaClientInitializationError(
        "Can't reach database server at `db:5432`",
        clientVersion,
        "P1001",
      ),
    );

    expect(logged).toMatchObject({
      type: "PrismaClientInitializationError",
      code: "P1001",
    });
    expect(written(logged)).not.toContain("db:5432");
  });

  it("keeps an error that is not a database error unchanged", () => {
    const error = new TypeError("Cannot read properties of undefined");

    expect(loggableError(error)).toBe(error);
  });
});
