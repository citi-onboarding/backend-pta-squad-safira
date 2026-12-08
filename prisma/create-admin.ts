import { pathToFileURL } from "node:url";

import { PrismaPg } from "@prisma/adapter-pg";
import { z } from "zod";

import {
  Prisma,
  PrismaClient,
} from "../src/shared/database/generated/client.js";
import { accountEmailSchema } from "../src/shared/security/account-email.js";
import { hashPassword } from "../src/shared/security/password.js";

const configurationSchema = z.object({
  DATABASE_URL: z
    .string()
    .trim()
    .pipe(z.url({ protocol: /^postgres(?:ql)?$/ })),
  ADMIN_NAME: z.string().trim().min(1),
  ADMIN_EMAIL: accountEmailSchema,
  ADMIN_PASSWORD: z.string().min(8),
});

const configurationMessages = {
  DATABASE_URL: "Informe uma URL válida de PostgreSQL em DATABASE_URL.",
  ADMIN_NAME: "Informe um nome não vazio em ADMIN_NAME.",
  ADMIN_EMAIL: "Informe um e-mail válido em ADMIN_EMAIL.",
  ADMIN_PASSWORD:
    "Informe uma senha com pelo menos 8 caracteres em ADMIN_PASSWORD.",
};

interface AdministratorInput {
  name: string;
  email: string;
  password: string;
}

type CreateAdministratorResult =
  | { status: "created"; name: string; email: string }
  | { status: "activeAdministratorExists" }
  | { status: "emailInUse" };

const maxTransactionAttempts = 3;

function isTransactionWriteConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code === "P2034";
  }
  return (
    error instanceof Error &&
    error.name === "DriverAdapterError" &&
    typeof error.cause === "object" &&
    error.cause !== null &&
    "kind" in error.cause &&
    error.cause.kind === "TransactionWriteConflict"
  );
}

export async function createFirstAdministrator(
  database: PrismaClient,
  input: AdministratorInput,
): Promise<CreateAdministratorResult> {
  const senhaHash = await hashPassword(input.password);

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await database.$transaction(
        async (transaction): Promise<CreateAdministratorResult> => {
          const administrator = await transaction.usuario.findFirst({
            where: { papel: "ADMINISTRADOR", ativo: true },
            select: { id: true },
          });
          if (administrator !== null) {
            return { status: "activeAdministratorExists" };
          }

          const existing = await transaction.usuario.findUnique({
            where: { email: input.email },
            select: { id: true },
          });
          if (existing !== null) {
            return { status: "emailInUse" };
          }

          const { nome, email } = await transaction.usuario.create({
            data: {
              nome: input.name,
              email: input.email,
              senhaHash,
              papel: "ADMINISTRADOR",
              ativo: true,
              codigoVendedor: null,
            },
            select: { nome: true, email: true },
          });
          return { status: "created", name: nome, email };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return { status: "emailInUse" };
      }
      if (
        attempt >= maxTransactionAttempts ||
        !isTransactionWriteConflict(error)
      ) {
        throw error;
      }
    }
  }
}

async function main(): Promise<void> {
  const config = configurationSchema.safeParse(process.env);
  if (!config.success) {
    const field = configurationSchema
      .keyof()
      .safeParse(config.error.issues[0]?.path[0]);
    console.error(
      field.success
        ? configurationMessages[field.data]
        : "Configuração inválida.",
    );
    process.exitCode = 1;
    return;
  }

  const { DATABASE_URL, ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = config.data;
  const database = new PrismaClient({
    adapter: new PrismaPg({ connectionString: DATABASE_URL }),
  });
  let result: CreateAdministratorResult;
  try {
    result = await createFirstAdministrator(database, {
      name: ADMIN_NAME,
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    });
  } finally {
    await database.$disconnect();
  }

  if (result.status === "created") {
    console.log(
      `A conta de administrador de ${result.name} (${result.email}) foi criada.`,
    );
    process.exitCode = 0;
    return;
  }

  console.error(
    result.status === "activeAdministratorExists"
      ? "Já existe um administrador ativo. Crie os outros pela tela de usuários."
      : "Este e-mail já está em uso.",
  );
  process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main();
  } catch (error) {
    console.error(
      "Não foi possível criar o administrador. Confira o DATABASE_URL, se o PostgreSQL está em execução e se as migrations foram aplicadas.",
    );
    // The error code (P2021 for a missing table, for example) carries no data.
    const code =
      error instanceof Prisma.PrismaClientKnownRequestError
        ? error.code
        : error instanceof Error && error.name !== "Error"
          ? error.name
          : undefined;
    if (code) console.error(`Código do erro: ${code}`);
    process.exitCode = 1;
  }
}
