import type { Papel } from "../../shared/database/generated/enums.js";
import type { ErpSalesperson } from "./users.schemas.js";
import { erpSalespeopleSchema } from "./users.schemas.js";

export interface UserRecord {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  ativo: boolean;
  codigoVendedor: string | null;
}

export interface NewUserData {
  nome: string;
  email: string;
  senhaHash: string;
  papel: Papel;
  codigoVendedor: string | null;
}

export interface UserChanges {
  nome?: string | undefined;
  papel?: Papel | undefined;
  ativo?: boolean | undefined;
  codigoVendedor?: string | null | undefined;
}

export interface CreateUserInput {
  nome: string;
  email: string;
  senha: string;
  papel: Papel;
  codigoVendedor?: string | null | undefined;
}

export interface UpdateOptions {
  // Refuse the change with LastAdministratorError when no other active
  // administrator would remain. Checked in the same transaction as the update.
  keepAnActiveAdministrator: boolean;
}

export interface UsersRepository {
  list(): Promise<UserRecord[]>;
  findById(id: string): Promise<UserRecord | null>;
  findByEmail(email: string): Promise<UserRecord | null>;
  findBySalespersonCode(code: string): Promise<UserRecord | null>;
  /** True when a synced client has this ERP salesperson name (RN-08). */
  hasClientsOfSalesperson(name: string): Promise<boolean>;
  listErpSalespeople(): Promise<ErpSalesperson[]>;
  create(data: NewUserData): Promise<UserRecord>;
  update(
    id: string,
    changes: UserChanges,
    options: UpdateOptions,
  ): Promise<UserRecord | null>;
  updatePasswordHash(id: string, senhaHash: string): Promise<boolean>;
}

export type HashPassword = (password: string) => Promise<string>;

export class UserConflictError extends Error {
  constructor(readonly field: "email" | "codigoVendedor") {
    super(`A user with this ${field} already exists.`);
    this.name = "UserConflictError";
  }
}

export class SalespersonCodeRequiredError extends Error {
  constructor() {
    super("A salesperson needs a salesperson code.");
    this.name = "SalespersonCodeRequiredError";
  }
}

// The ERP has no salesperson code: the code is the salesperson name as the ERP
// writes it in its clients, so a name no client has would give an empty
// portfolio.
export class UnknownSalespersonError extends Error {
  constructor() {
    super(
      "No synchronized client has this salesperson. Use the salesperson name exactly as the ERP writes it.",
    );
    this.name = "UnknownSalespersonError";
  }
}

export class LastAdministratorError extends Error {
  constructor() {
    super("At least one active administrator is required.");
    this.name = "LastAdministratorError";
  }
}

export class UsersService {
  constructor(
    private readonly repository: UsersRepository,
    private readonly hashPassword: HashPassword,
  ) {}

  list(): Promise<UserRecord[]> {
    return this.repository.list();
  }

  async listErpSalespeople(): Promise<ErpSalesperson[]> {
    const salespeople = await this.repository.listErpSalespeople();
    return erpSalespeopleSchema.parse(
      salespeople.toSorted((left, right) =>
        left.codigoVendedor.localeCompare(right.codigoVendedor, "pt-BR"),
      ),
    );
  }

  async create(input: CreateUserInput): Promise<UserRecord> {
    const codigoVendedor = input.codigoVendedor ?? null;

    if (input.papel === "VENDEDOR" && !codigoVendedor) {
      throw new SalespersonCodeRequiredError();
    }
    if (await this.repository.findByEmail(input.email)) {
      throw new UserConflictError("email");
    }
    if (
      codigoVendedor !== null &&
      (await this.repository.findBySalespersonCode(codigoVendedor))
    ) {
      throw new UserConflictError("codigoVendedor");
    }
    if (
      codigoVendedor !== null &&
      !(await this.repository.hasClientsOfSalesperson(codigoVendedor))
    ) {
      throw new UnknownSalespersonError();
    }

    return this.repository.create({
      nome: input.nome,
      email: input.email,
      senhaHash: await this.hashPassword(input.senha),
      papel: input.papel,
      codigoVendedor,
    });
  }

  async update(id: string, changes: UserChanges): Promise<UserRecord | null> {
    const current = await this.repository.findById(id);
    if (current === null) {
      return null;
    }

    const papel = changes.papel ?? current.papel;
    const ativo = changes.ativo ?? current.ativo;
    const codigoVendedor =
      changes.codigoVendedor === undefined
        ? current.codigoVendedor
        : changes.codigoVendedor;

    if (papel === "VENDEDOR" && !codigoVendedor) {
      throw new SalespersonCodeRequiredError();
    }
    if (codigoVendedor !== null && codigoVendedor !== current.codigoVendedor) {
      const owner = await this.repository.findBySalespersonCode(codigoVendedor);
      if (owner !== null && owner.id !== id) {
        throw new UserConflictError("codigoVendedor");
      }
      if (!(await this.repository.hasClientsOfSalesperson(codigoVendedor))) {
        throw new UnknownSalespersonError();
      }
    }

    const losesAnAdministrator =
      current.papel === "ADMINISTRADOR" &&
      current.ativo &&
      (papel !== "ADMINISTRADOR" || !ativo);

    return this.repository.update(id, changes, {
      keepAnActiveAdministrator: losesAnAdministrator,
    });
  }

  async resetPassword(id: string, senha: string): Promise<boolean> {
    return this.repository.updatePasswordHash(
      id,
      await this.hashPassword(senha),
    );
  }
}
