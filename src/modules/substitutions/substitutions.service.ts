import {
  businessDate,
  toDateOnly,
  toUtcDate,
} from "../../shared/credit/business-date.js";
import type { Papel } from "../../shared/database/generated/enums.js";
import { noCoverageReason } from "../../shared/substitutions/coverage.js";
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

export interface SubstitutionRecord {
  id: string;
  vendedor: UserRecord;
  substituto: UserRecord;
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

const collator = new Intl.Collator("pt-BR");

function compareRecords(a: SubstitutionRecord, b: SubstitutionRecord): number {
  return (
    a.inicio.getTime() - b.inicio.getTime() ||
    collator.compare(a.vendedor.nome, b.vendedor.nome) ||
    collator.compare(a.id, b.id)
  );
}

function isSalesperson(user: UserRecord): boolean {
  return (
    user.papel === "VENDEDOR" && user.ativo && user.codigoVendedor !== null
  );
}

function toPerson({
  id,
  nome,
  codigoVendedor,
}: UserRecord): Substitution["vendedor"] {
  return { id, nome, codigoVendedor };
}

function toItem(record: SubstitutionRecord, today: string): Substitution {
  const inicio = toDateOnly(record.inicio);
  const motivoSemEfeito = noCoverageReason(record.vendedor, record.substituto);
  const byDates = inicio <= today ? "EM_VIGOR" : "AGENDADA";
  return {
    id: record.id,
    vendedor: toPerson(record.vendedor),
    substituto: toPerson(record.substituto),
    inicio,
    fim: toDateOnly(record.fim),
    situacao: motivoSemEfeito === null ? byDates : "SEM_EFEITO",
    motivoSemEfeito,
    criadoEm: record.criadoEm.toISOString(),
  };
}

function alreadyEnded(): SubstitutionRuleError {
  return new SubstitutionRuleError(
    "SUBSTITUICAO_ENCERRADA",
    "The substitution has already ended.",
  );
}

export class SubstitutionsService {
  constructor(
    private readonly repository: SubstitutionsRepository,
    private readonly now: () => Date,
  ) {}

  async list(): Promise<SubstitutionList> {
    const today = businessDate(this.now());
    const records = await this.repository.listOpen(toUtcDate(today));
    return {
      itens: records
        .sort(compareRecords)
        .map((record) => toItem(record, today)),
    };
  }

  async listSalespeople(): Promise<SubstitutionSalespeople> {
    const salespeople = await this.repository.listSalespeople();
    return salespeople.sort((a, b) => collator.compare(a.nome, b.nome));
  }

  /**
   * Checks, in order: both users are active salespeople with a code, they are
   * different, the period is valid, and it overlaps no other substitution of
   * the covered salesperson. The checks and the write run under one lock.
   */
  create(userId: string, body: CreateSubstitutionBody): Promise<Substitution> {
    const { vendedorId, substitutoId, inicio, fim } = body;
    const today = businessDate(this.now());

    return this.repository.withSalespersonLock(vendedorId, async (store) => {
      const users = await store.findUsers([vendedorId, substitutoId]);
      const valid = [vendedorId, substitutoId].every((id) =>
        users.some((user) => user.id === id && isSalesperson(user)),
      );
      if (!valid) {
        throw new SubstitutionRuleError(
          "VENDEDOR_INVALIDO",
          "Both users must be active salespeople with a salesperson code.",
        );
      }
      if (vendedorId === substitutoId) {
        throw new SubstitutionRuleError(
          "MESMO_VENDEDOR",
          "A salesperson cannot cover themselves.",
        );
      }
      if (fim < inicio || inicio < today) {
        throw new SubstitutionRuleError(
          "PERIODO_INVALIDO",
          "The period must start today or later and end on or after its start.",
        );
      }
      const period = { inicio: toUtcDate(inicio), fim: toUtcDate(fim) };
      if (await store.hasOverlap(vendedorId, period.inicio, period.fim)) {
        throw new SubstitutionRuleError(
          "SUBSTITUICAO_SOBREPOSTA",
          "The salesperson already has a substitution in this period.",
        );
      }
      const record = await store.create({
        vendedorId,
        substitutoId,
        criadoPorId: userId,
        ...period,
      });
      return toItem(record, today);
    });
  }

  /** The record is kept; the substitute loses the access on the next request. */
  async end(id: string): Promise<void> {
    const found = await this.repository.findById(id);
    if (found === null) throw new SubstitutionNotFoundError();
    const now = this.now();
    if (
      found.encerradaEm !== null ||
      toDateOnly(found.fim) < businessDate(now) ||
      !(await this.repository.end(id, now))
    ) {
      throw alreadyEnded();
    }
  }
}
