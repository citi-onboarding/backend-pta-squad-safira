import type {
  NewSubstitution,
  SalespersonRecord,
  SubstitutionRecord,
  SubstitutionsRepository,
  SubstitutionsStore,
  UserRecord,
} from "./substitutions.service.js";

// In-memory repository for the substitutions service: the database is an
// external dependency. The service itself is real.

function user(
  index: number,
  nome: string,
  overrides: Partial<UserRecord> = {},
): UserRecord {
  return {
    id: `019a0000-0000-7000-8000-${String(index).padStart(12, "0")}`,
    nome,
    papel: "VENDEDOR",
    ativo: true,
    codigoVendedor: `${nome} ERP`,
    ...overrides,
  };
}

export const patricia = user(11, "Patrícia");
export const juliana = user(12, "Juliana");
export const alvaro = user(13, "Álvaro");
export const inactive = user(14, "Inativa", { ativo: false });
export const withoutCode = user(15, "Sem Código", { codigoVendedor: null });
export const manager = user(16, "Fernanda", {
  papel: "GERENTE",
  codigoVendedor: null,
});

export function utc(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export class InMemorySubstitutionsRepository implements SubstitutionsRepository {
  readonly users = new Map(
    [patricia, juliana, alvaro, inactive, withoutCode, manager].map((row) => [
      row.id,
      row,
    ]),
  );
  readonly rows: (SubstitutionRecord & { criadoPorId: string })[] = [];
  readonly locked: string[] = [];

  add(
    vendedor: UserRecord,
    substituto: UserRecord,
    inicio: string,
    fim: string,
    overrides: Partial<SubstitutionRecord> = {},
  ): SubstitutionRecord {
    const row = {
      id: `019a0000-0000-7000-8000-${String(200 + this.rows.length).padStart(12, "0")}`,
      inicio: utc(inicio),
      fim: utc(fim),
      criadoEm: new Date("2026-12-01T12:00:00.000Z"),
      encerradaEm: null,
      criadoPorId: manager.id,
      vendedor,
      substituto,
      ...overrides,
    };
    this.rows.push(row);
    return row;
  }

  listOpen(from: Date): Promise<SubstitutionRecord[]> {
    return Promise.resolve(
      this.rows.filter((row) => row.encerradaEm === null && row.fim >= from),
    );
  }

  listSalespeople(): Promise<SalespersonRecord[]> {
    return Promise.resolve(
      [...this.users.values()].flatMap(
        ({ id, nome, papel, ativo, codigoVendedor }) =>
          papel === "VENDEDOR" && ativo && codigoVendedor !== null
            ? [{ id, nome, codigoVendedor }]
            : [],
      ),
    );
  }

  withSalespersonLock<T>(
    vendedorId: string,
    work: (store: SubstitutionsStore) => Promise<T>,
  ): Promise<T> {
    this.locked.push(vendedorId);
    return work({
      findUsers: (ids) =>
        Promise.resolve(
          ids.flatMap((id) => {
            const found = this.users.get(id);
            return found === undefined ? [] : [found];
          }),
        ),
      hasOverlap: (id, inicio, fim) =>
        Promise.resolve(
          this.rows.some(
            (row) =>
              row.vendedor.id === id &&
              row.encerradaEm === null &&
              row.inicio <= fim &&
              row.fim >= inicio,
          ),
        ),
      create: (input: NewSubstitution) => {
        const vendedor = this.users.get(input.vendedorId);
        const substituto = this.users.get(input.substitutoId);
        if (vendedor === undefined || substituto === undefined) {
          throw new Error("Unknown user");
        }
        const row = this.add(vendedor, substituto, "2000-01-01", "2000-01-01", {
          inicio: input.inicio,
          fim: input.fim,
        });
        return Promise.resolve(row);
      },
    });
  }

  findById(id: string) {
    return Promise.resolve(this.rows.find((row) => row.id === id) ?? null);
  }

  end(id: string, at: Date): Promise<boolean> {
    const row = this.rows.find((candidate) => candidate.id === id);
    if (row?.encerradaEm !== null) {
      return Promise.resolve(false);
    }
    row.encerradaEm = at;
    return Promise.resolve(true);
  }
}
