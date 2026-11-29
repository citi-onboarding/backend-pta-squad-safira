import { Prisma } from "../database/generated/client.js";

const databaseErrors = [
  Prisma.PrismaClientValidationError,
  Prisma.PrismaClientKnownRequestError,
  Prisma.PrismaClientUnknownRequestError,
  Prisma.PrismaClientInitializationError,
  Prisma.PrismaClientRustPanicError,
];

/**
 * What to log under `err`. A database client error repeats the failing query,
 * with its values, in its message and in the first lines of its stack, so only
 * its type, code, and stack frames are kept. Other errors are logged as they are.
 */
export function loggableError(error: unknown): unknown {
  if (!databaseErrors.some((type) => error instanceof type)) {
    return error;
  }
  const { name, stack = "" } = error as Error;
  const code =
    "code" in (error as object) ? (error as { code: unknown }).code : undefined;
  return {
    type: name,
    ...(typeof code === "string" ? { code } : {}),
    stack: stack
      .split("\n")
      .filter((line) => /^\s+at /.test(line))
      .join("\n"),
  };
}
