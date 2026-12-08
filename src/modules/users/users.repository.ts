import type { Database } from "../../shared/database/create-database.js";
import type { Papel } from "../../shared/database/generated/enums.js";
import type { ErpSalesperson } from "./users.schemas.js";
import { LastAdministratorError, UserConflictError } from "./users.service.js";
import type {
  NewUserData,
  UpdateOptions,
  UserChanges,
  UserRecord,
  UsersRepository,
} from "./users.service.js";

const userFields = {
  id: true,
  nome: true,
  email: true,
  papel: true,
  ativo: true,
  codigoVendedor: true,
} as const;

interface UpdateData {
  nome?: string;
  papel?: Papel;
  ativo?: boolean;
  codigoVendedor?: string | null;
}

// Prisma rejects properties set to undefined, so only the changes that were
// actually sent are passed on.
function toUpdateData(changes: UserChanges): UpdateData {
  const data: UpdateData = {};
  if (changes.nome !== undefined) {
    data.nome = changes.nome;
  }
  if (changes.papel !== undefined) {
    data.papel = changes.papel;
  }
  if (changes.ativo !== undefined) {
    data.ativo = changes.ativo;
  }
  if (changes.codigoVendedor !== undefined) {
    data.codigoVendedor = changes.codigoVendedor;
  }
  return data;
}

// A unique-constraint violation (Prisma code P2002) means another request
// stored the same email or salesperson code first; it becomes the same
// conflict the service raises after its own checks.
function toConflict(error: unknown): unknown {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  ) {
    return new UserConflictError(
      JSON.stringify(error).includes("codigoVendedor")
        ? "codigoVendedor"
        : "email",
    );
  }
  return error;
}

export class PrismaUsersRepository implements UsersRepository {
  constructor(private readonly database: Database) {}

  list(): Promise<UserRecord[]> {
    return this.database.usuario.findMany({
      select: userFields,
      orderBy: { nome: "asc" },
    });
  }

  findById(id: string): Promise<UserRecord | null> {
    return this.database.usuario.findUnique({
      where: { id },
      select: userFields,
    });
  }

  findByEmail(email: string): Promise<UserRecord | null> {
    return this.database.usuario.findUnique({
      where: { email },
      select: userFields,
    });
  }

  findBySalespersonCode(code: string): Promise<UserRecord | null> {
    return this.database.usuario.findUnique({
      where: { codigoVendedor: code },
      select: userFields,
    });
  }

  async hasClientsOfSalesperson(name: string): Promise<boolean> {
    const client = await this.database.cliente.findFirst({
      where: { codigoVendedor: name },
      select: { id: true },
    });
    return client !== null;
  }

  async listErpSalespeople(): Promise<ErpSalesperson[]> {
    const salespersonGroups = await this.database.cliente.groupBy({
      by: ["codigoVendedor"],
    });
    const salespersonCodes = salespersonGroups
      .map(({ codigoVendedor }) => codigoVendedor)
      .filter((code) => code.trim().length > 0);
    if (salespersonCodes.length === 0) return [];

    const users = await this.database.usuario.findMany({
      where: {
        codigoVendedor: { in: salespersonCodes },
      },
      select: {
        codigoVendedor: true,
        id: true,
        nome: true,
        ativo: true,
        papel: true,
      },
    });
    const occupants = new Map(
      users.map(({ codigoVendedor, ...usuario }) => [codigoVendedor, usuario]),
    );

    return salespersonCodes.map((codigoVendedor) => ({
      codigoVendedor,
      usuario: occupants.get(codigoVendedor) ?? null,
    }));
  }

  async create(data: NewUserData): Promise<UserRecord> {
    try {
      return await this.database.usuario.create({ data, select: userFields });
    } catch (error) {
      throw toConflict(error);
    }
  }

  async update(
    id: string,
    changes: UserChanges,
    { keepAnActiveAdministrator }: UpdateOptions,
  ): Promise<UserRecord | null> {
    try {
      return await this.database.$transaction(async (transaction) => {
        if (keepAnActiveAdministrator) {
          // Locks the active administrators: a simultaneous change waits for
          // this transaction and then sees the administrators it left active.
          const administrators = await transaction.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "Usuario"
            WHERE "papel" = 'ADMINISTRADOR' AND "ativo"
            FOR UPDATE`;
          if (
            !administrators.some((administrator) => administrator.id !== id)
          ) {
            throw new LastAdministratorError();
          }
        }

        const { count } = await transaction.usuario.updateMany({
          where: { id },
          data: toUpdateData(changes),
        });
        if (count === 0) {
          return null;
        }
        return transaction.usuario.findUnique({
          where: { id },
          select: userFields,
        });
      });
    } catch (error) {
      throw toConflict(error);
    }
  }

  async updatePasswordHash(id: string, senhaHash: string): Promise<boolean> {
    const { count } = await this.database.usuario.updateMany({
      where: { id },
      data: { senhaHash },
    });
    return count > 0;
  }
}
