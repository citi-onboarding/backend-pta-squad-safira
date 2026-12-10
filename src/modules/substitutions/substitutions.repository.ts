import type { Database } from "../../shared/database/create-database.js";
import type {
  SalespersonRecord,
  SubstitutionRecord,
  SubstitutionsRepository,
  SubstitutionsStore,
} from "./substitutions.service.js";

const personFields = {
  select: { id: true, nome: true, codigoVendedor: true },
} as const;

const substitutionFields = {
  id: true,
  inicio: true,
  fim: true,
  criadoEm: true,
  encerradaEm: true,
  vendedor: personFields,
  substituto: personFields,
} as const;

export class PrismaSubstitutionsRepository implements SubstitutionsRepository {
  constructor(private readonly database: Database) {}

  listOpen(from: Date): Promise<SubstitutionRecord[]> {
    return this.database.substituicao.findMany({
      where: { encerradaEm: null, fim: { gte: from } },
      select: substitutionFields,
    });
  }

  async listSalespeople(): Promise<SalespersonRecord[]> {
    const users = await this.database.usuario.findMany({
      where: {
        papel: "VENDEDOR",
        ativo: true,
        codigoVendedor: { not: null },
      },
      select: { id: true, nome: true, codigoVendedor: true },
    });
    return users.flatMap(({ codigoVendedor, ...user }) =>
      codigoVendedor === null ? [] : [{ ...user, codigoVendedor }],
    );
  }

  withSalespersonLock<T>(
    vendedorId: string,
    work: (store: SubstitutionsStore) => Promise<T>,
  ): Promise<T> {
    return this.database.$transaction(async (transaction) => {
      // No row exists to lock before the substitution, so concurrent requests
      // for the same salesperson wait on this key until the transaction ends.
      const key = `substitution:${vendedorId}`;
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;

      return work({
        findUsers: (ids) =>
          transaction.usuario.findMany({
            where: { id: { in: ids } },
            select: {
              id: true,
              nome: true,
              papel: true,
              ativo: true,
              codigoVendedor: true,
            },
          }),
        hasOverlap: async (id, inicio, fim) =>
          (await transaction.substituicao.findFirst({
            where: {
              vendedorId: id,
              encerradaEm: null,
              inicio: { lte: fim },
              fim: { gte: inicio },
            },
            select: { id: true },
          })) !== null,
        create: (data) =>
          transaction.substituicao.create({
            data,
            select: substitutionFields,
          }),
      });
    });
  }

  findById(
    id: string,
  ): Promise<Pick<SubstitutionRecord, "fim" | "encerradaEm"> | null> {
    return this.database.substituicao.findUnique({
      where: { id },
      select: { fim: true, encerradaEm: true },
    });
  }

  async end(id: string, at: Date): Promise<boolean> {
    const { count } = await this.database.substituicao.updateMany({
      where: { id, encerradaEm: null },
      data: { encerradaEm: at },
    });
    return count === 1;
  }
}
