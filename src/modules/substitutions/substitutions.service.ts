import type { Papel } from "../../shared/database/generated/enums.js";
import type {
  CreateSubstitutionBody,
  Substitution,
  SubstitutionList,
  SubstitutionProblemCode,
  SubstitutionSalespeople,
} from "./substitutions.schemas.js";

export interface SalespersonRecord {
  id: string;
  nome: string;
  codigoVendedor: string;
}

export interface UserRecord {
  id: string;
  nome: string;
  papel: Papel;
  ativo: boolean;
  codigoVendedor: string | null;
}

interface PersonRecord {
  id: string;
  nome: string;
  codigoVendedor: string | null;
}

export interface SubstitutionRecord {
  id: string;
  vendedor: PersonRecord;
  substituto: PersonRecord;
  /** Day-only dates, at midnight UTC. */
  inicio: Date;
  fim: Date;
  criadoEm: Date;
  encerradaEm: Date | null;
}

export interface NewSubstitution {
  vendedorId: string;
  substitutoId: string;
  criadoPorId: string;
  inicio: Date;
  fim: Date;
}

/** Reads and writes that run while the covered salesperson is locked. */
export interface SubstitutionsStore {
  findUsers(ids: string[]): Promise<UserRecord[]>;
  /** A substitution of the salesperson, not ended, with a day in the period. */
  hasOverlap(vendedorId: string, inicio: Date, fim: Date): Promise<boolean>;
  create(input: NewSubstitution): Promise<SubstitutionRecord>;
}

export interface SubstitutionsRepository {
  /** Not ended, with the last day on or after `from`. */
  listOpen(from: Date): Promise<SubstitutionRecord[]>;
  /** Active salespeople with a salesperson code. */
  listSalespeople(): Promise<SalespersonRecord[]>;
  /** One transaction; calls for the same salesperson run one at a time. */
  withSalespersonLock<T>(
    vendedorId: string,
    work: (store: SubstitutionsStore) => Promise<T>,
  ): Promise<T>;
  findById(
    id: string,
  ): Promise<Pick<SubstitutionRecord, "fim" | "encerradaEm"> | null>;
  /** False when it was already ended. */
  end(id: string, at: Date): Promise<boolean>;
}

export class SubstitutionRuleError extends Error {
  constructor(
    readonly codigo: SubstitutionProblemCode,
    message: string,
  ) {
    super(message);
  }
}

export class SubstitutionNotFoundError extends Error {
  constructor() {
    super("Substitution not found.");
  }
}

export class SubstitutionsService {
  constructor(
    private readonly repository: SubstitutionsRepository,
    private readonly now: () => Date,
  ) {}

  list(): Promise<SubstitutionList> {
    throw new Error("Not implemented");
  }

  listSalespeople(): Promise<SubstitutionSalespeople> {
    throw new Error("Not implemented");
  }

  create(
    _userId: string,
    _body: CreateSubstitutionBody,
  ): Promise<Substitution> {
    throw new Error("Not implemented");
  }

  end(_id: string): Promise<void> {
    throw new Error("Not implemented");
  }
}
