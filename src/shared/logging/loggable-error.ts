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
  const code = databaseErrorCode(error);
  return {
    type: name,
    ...(code === undefined ? {} : { code }),
    stack: stack
      .split("\n")
      .filter((line) => /^\s+at /.test(line))
      .join("\n"),
  };
}

function databaseErrorCode(error: unknown): string | undefined {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code;
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return error.errorCode;
  }
  return undefined;
}
