import { vi } from "vitest";

import type {
  ErpCliente,
  ErpPageQuery,
  ErpProduto,
  ErpTitulo,
} from "../../shared/erp/erp-client.schemas.js";
import type {
  ErpClient,
  ErpReadOptions,
} from "../../shared/erp/erp-client.service.js";
import { ErpRecusouError } from "../../shared/erp/erp-client.service.js";
import type {
  ClienteData,
  CyclePage,
  ProdutoData,
  RunIds,
  RunOutcome,
  RunRecord,
  SyncRepository,
  SyncStatusSnapshot,
  SyncType,
} from "./sync.service.js";
import type { TituloData, TituloKey } from "./sync-titulos.service.js";

// Test doubles for the sync service: an in-memory repository (the database is
// an external dependency) and a simulated ERP. The service itself is real.

export function erpCliente(
  index: number,
  overrides: Partial<ErpCliente> = {},
): ErpCliente {
  const code = `C${String(index).padStart(3, "0")}`;
  return {
    codigo: code,
    razaoSocial: `Cliente ${code} Ltda`,
    cnpj: String(10_000_000_000_000 + index).padStart(14, "0"),
    cidade: "Recife",
    uf: "PE",
    segmento: "Construtora",
    limiteCreditoCentavos: 100_000 + index,
    vendedor: "V01",
    dataCadastro: "2024-01-10",
    status: "ATIVO",
    atualizadoEm: "2026-11-01T08:00:00.000Z",
    ...overrides,
  };
}

export function erpProduto(
  index: number,
  overrides: Partial<ErpProduto> = {},
): ErpProduto {
  const code = `P${String(index).padStart(3, "0")}`;
  return {
    codigo: code,
    descricao: `Produto ${code}`,
    categoria: "Cabos",
    unidade: "UN",
    precoTabelaCentavos: 1_000 + index,
    ativo: true,
    atualizadoEm: "2026-11-01T08:00:00.000Z",
    ...overrides,
  };
}

/** An ERP receivable of client C001 by default, installment "1/1". */
export function erpTitulo(
  index: number,
  overrides: Partial<ErpTitulo> = {},
): ErpTitulo {
  return {
    numero: 900_000 + index,
    cliente: "C001",
    pedidoErp: 70_000 + index,
    parcela: "1/1",
    valorCentavos: 10_000 + index,
    emissao: "2026-10-05",
    vencimento: "2026-11-04",
    pagamento: null,
    status: "EM_ABERTO",
    atualizadoEm: "2026-11-01T08:00:00.000Z",
    ...overrides,
  };
}

export function many<T>(count: number, build: (index: number) => T): T[] {
  return Array.from({ length: count }, (_, index) => build(index + 1));
}

function pageOf<T extends { atualizadoEm: string }>(
  items: T[],
  query: ErpPageQuery = {},
) {
  const size = query.tamanho ?? 50;
  const page = query.pagina ?? 1;
  const since = query.atualizadoDesde;
  const filtered =
    since === undefined
      ? items
      : items.filter((item) => item.atualizadoEm >= since);
  return {
    dados: filtered.slice((page - 1) * size, page * size),
    pagina: page,
    tamanho: size,
    total: filtered.length,
    totalPaginas: Math.max(1, Math.ceil(filtered.length / size)),
  };
}

type ListedType = "clientes" | "produtos" | "titulos";

export function simulatedErp(
  initial: {
    clientes?: ErpCliente[];
    produtos?: ErpProduto[];
    titulos?: ErpTitulo[];
  } = {},
) {
  const state = {
    clientes: [...(initial.clientes ?? [])],
    produtos: [...(initial.produtos ?? [])],
    titulos: [...(initial.titulos ?? [])],
    // Usage-limit waits (seconds) the next read of each type notifies, as the
    // real ERP client does before waiting on a 429.
    waits: { clientes: [], produtos: [], titulos: [] } as Record<
      ListedType,
      number[]
    >,
  };
  function list<T extends { atualizadoEm: string }>(
    tipo: ListedType,
    items: () => T[],
  ) {
    return (query?: ErpPageQuery, options?: ErpReadOptions) => {
      for (const seconds of state.waits[tipo].splice(0)) {
        options?.onRateLimitWait?.(seconds);
      }
      return Promise.resolve(pageOf(items(), query));
    };
  }
  const erpClient = {
    listClientes: vi.fn(list("clientes", () => state.clientes)),
    listProdutos: vi.fn(list("produtos", () => state.produtos)),
    getCliente: vi.fn((codigo: string) => {
      const found = state.clientes.find((cliente) => cliente.codigo === codigo);
      return found
        ? Promise.resolve(found)
        : Promise.reject(new ErpRecusouError(404, "Cliente não encontrado."));
    }),
    listTitulos: vi.fn(list("titulos", () => state.titulos)),
    criarPedido: vi.fn(),
    consultarPedido: vi.fn(),
  };
  return {
    erpClient: erpClient as unknown as ErpClient,
    mock: erpClient,
    state,
  };
}

interface StoredRun extends RunOutcome {
  id: string;
  tipo: SyncType;
  iniciouEm: Date;
  terminouEm: Date | null;
}

function keyOf(key: TituloKey): string {
  return `${key.numero}|${String(key.parcela)}`;
}

/** A stored run as the run list reads it, with the report as JSON. */
function recordOf(run: StoredRun): RunRecord {
  return {
    tipo: run.tipo,
    iniciouEm: run.iniciouEm,
    resultado: run.resultado,
    itensLidos: run.itensLidos,
    detalhe: run.detalhe,
    relatorio:
      run.resultado === "EM_ANDAMENTO"
        ? null
        : {
            itensIgnorados: run.itensIgnorados,
            modo: run.modo,
            itensAlterados: run.itensAlterados,
            esperouPorLimite: run.esperouPorLimite,
            segundosAguardandoLimite: run.segundosAguardandoLimite,
            ...(run.falha === null ? {} : { falha: run.falha }),
          },
  };
}

// Like the @db.Date columns: only the UTC calendar day is kept.
function dayOf(date: Date): Date {
  return new Date(date.toISOString().slice(0, 10));
}

// Mirrors the error Prisma throws when a unique column (such as CNPJ)
// already holds the value.
export function uniqueViolation(): Error {
  return Object.assign(
    new Error("Unique constraint failed on the fields: (`cnpj`)"),
    {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
    },
  );
}

// Mirrors any known Prisma request error by its code, such as P2034 (write
// conflict or deadlock) or P2000 (value too long for the column).
export function prismaError(code: string): Error {
  return Object.assign(new Error(`Prisma request failed with ${code}`), {
    name: "PrismaClientKnownRequestError",
    code,
  });
}

export class InMemorySyncRepository implements SyncRepository {
  readonly clientes = new Map<string, ClienteData>();
  readonly produtos = new Map<string, ProdutoData>();
  readonly titulos = new Map<string, TituloData>();
  readonly runs: StoredRun[] = [];
  /** Rows written by an older version, listed as they are (BACK-03 rows). */
  readonly legacyRecords: RunRecord[] = [];
  readonly savedPages: { tipo: SyncType; codes: string[] }[] = [];
  private lockHeld = false;

  holdLock(): void {
    this.lockHeld = true;
  }

  findClientes(codes: string[]): Promise<ClienteData[]> {
    return Promise.resolve(
      codes.flatMap((code) => this.clientes.get(code) ?? []),
    );
  }

  findProdutos(codes: string[]): Promise<ProdutoData[]> {
    return Promise.resolve(
      codes.flatMap((code) => this.produtos.get(code) ?? []),
    );
  }

  saveClientes(rows: ClienteData[]): Promise<void> {
    // Like the unique CNPJ column, and like one transaction: all or nothing.
    const owners = new Map(
      [...this.clientes.values()].map((row) => [row.cnpj, row.codigoErp]),
    );
    for (const row of rows) {
      const owner = owners.get(row.cnpj);
      if (owner !== undefined && owner !== row.codigoErp) {
        return Promise.reject(uniqueViolation());
      }
      owners.set(row.cnpj, row.codigoErp);
    }
    for (const row of rows) this.clientes.set(row.codigoErp, { ...row });
    this.savedPages.push({
      tipo: "SINCRONIZACAO_CLIENTES",
      codes: rows.map((row) => row.codigoErp),
    });
    return Promise.resolve();
  }

  saveProdutos(rows: ProdutoData[]): Promise<void> {
    for (const row of rows) this.produtos.set(row.codigoErp, { ...row });
    this.savedPages.push({
      tipo: "SINCRONIZACAO_PRODUTOS",
      codes: rows.map((row) => row.codigoErp),
    });
    return Promise.resolve();
  }

  deactivateClientesExcept(codes: string[]): Promise<number> {
    let count = 0;
    for (const [code, row] of this.clientes) {
      if (!codes.includes(code) && row.status !== "INATIVO") {
        this.clientes.set(code, { ...row, status: "INATIVO" });
        count += 1;
      }
    }
    return Promise.resolve(count);
  }

  deactivateProdutosExcept(codes: string[]): Promise<number> {
    let count = 0;
    for (const [code, row] of this.produtos) {
      if (!codes.includes(code) && row.ativo) {
        this.produtos.set(code, { ...row, ativo: false });
        count += 1;
      }
    }
    return Promise.resolve(count);
  }

  findClienteIds(
    codigosErp: string[],
  ): Promise<{ codigoErp: string; id: string }[]> {
    return Promise.resolve(
      codigosErp
        .filter((code) => this.clientes.has(code))
        .map((code) => ({ codigoErp: code, id: `id-${code}` })),
    );
  }

  findTitulos(keys: TituloKey[]): Promise<TituloData[]> {
    return Promise.resolve(
      keys.flatMap((key) => this.titulos.get(keyOf(key)) ?? []),
    );
  }

  saveTitulos(rows: TituloData[]): Promise<void> {
    for (const row of rows) {
      this.titulos.set(keyOf(row), {
        ...row,
        emissao: dayOf(row.emissao),
        vencimento: dayOf(row.vencimento),
        pagamento: row.pagamento === null ? null : dayOf(row.pagamento),
      });
    }
    this.savedPages.push({
      tipo: "SINCRONIZACAO_TITULOS",
      codes: rows.map((row) => `${row.numero} ${String(row.parcela)}`),
    });
    return Promise.resolve();
  }

  countTitulosExcept(keys: TituloKey[]): Promise<number> {
    const read = new Set(keys.map(keyOf));
    return Promise.resolve(
      [...this.titulos.keys()].filter((key) => !read.has(key)).length,
    );
  }

  listCycles(pagina: number, tamanho: number): Promise<CyclePage> {
    const records = [...this.legacyRecords, ...this.runs.map(recordOf)];
    const starts = [
      ...new Set(records.map((record) => record.iniciouEm.getTime())),
    ].sort((a, b) => b - a);
    const page = starts.slice((pagina - 1) * tamanho, pagina * tamanho);
    const primeiroSucesso: CyclePage["primeiroSucesso"] = {};
    for (const record of [...records].sort(
      (a, b) => a.iniciouEm.getTime() - b.iniciouEm.getTime(),
    )) {
      if (record.resultado === "SUCESSO") {
        primeiroSucesso[record.tipo] ??= record.iniciouEm;
      }
    }
    return Promise.resolve({
      total: starts.length,
      ciclos: page.map((start) =>
        records.filter((record) => record.iniciouEm.getTime() === start),
      ),
      primeiroSucesso,
    });
  }

  async saveClienteOnDemand(row: ClienteData): Promise<boolean> {
    if (await this.isRunInProgress()) return false;
    await this.saveClientes([row]);
    return true;
  }

  async deactivateClienteOnDemand(codigo: string): Promise<boolean> {
    if (await this.isRunInProgress()) return false;
    const row = this.clientes.get(codigo);
    if (row) this.clientes.set(codigo, { ...row, status: "INATIVO" });
    return true;
  }

  lastSuccessfulStart(tipo: SyncType): Promise<Date | null> {
    const success = this.runs
      .filter((run) => run.tipo === tipo && run.resultado === "SUCESSO")
      .at(-1);
    return Promise.resolve(success?.iniciouEm ?? null);
  }

  // A receivable run moves the start only when it and the client run of its
  // cycle read every page.
  lastReceivableStart(): Promise<Date | null> {
    const complete = (run: StoredRun) =>
      run.resultado === "SUCESSO" || run.resultado === "PARCIAL";
    const moved = this.runs
      .filter(
        (run) =>
          run.tipo === "SINCRONIZACAO_TITULOS" &&
          complete(run) &&
          this.runs.some(
            (other) =>
              other.tipo === "SINCRONIZACAO_CLIENTES" &&
              other.iniciouEm.getTime() === run.iniciouEm.getTime() &&
              complete(other),
          ),
      )
      .at(-1);
    return Promise.resolve(moved?.iniciouEm ?? null);
  }

  startRun(now: Date): Promise<RunIds | null> {
    if (this.lockHeld) return Promise.resolve(null);
    const ids: RunIds = {
      clientes: `run-${String(this.runs.length + 1)}`,
      produtos: `run-${String(this.runs.length + 2)}`,
      titulos: `run-${String(this.runs.length + 3)}`,
    };
    for (const [tipo, id] of [
      ["SINCRONIZACAO_CLIENTES", ids.clientes],
      ["SINCRONIZACAO_PRODUTOS", ids.produtos],
      ["SINCRONIZACAO_TITULOS", ids.titulos],
    ] as const) {
      this.runs.push({
        id,
        tipo,
        iniciouEm: now,
        terminouEm: null,
        resultado: "EM_ANDAMENTO",
        itensLidos: 0,
        itensIgnorados: [],
        erros: 0,
        pendencias: 0,
        detalhe: null,
        modo: "INCREMENTAL",
        itensAlterados: 0,
        esperouPorLimite: false,
        segundosAguardandoLimite: 0,
        falha: null,
      });
    }
    return Promise.resolve(ids);
  }

  finishRun(
    id: string,
    outcome: RunOutcome & { terminouEm: Date },
  ): Promise<void> {
    const run = this.runs.find((entry) => entry.id === id);
    if (run) Object.assign(run, outcome);
    return Promise.resolve();
  }

  isRunInProgress(): Promise<boolean> {
    return Promise.resolve(
      this.lockHeld ||
        this.runs.some((run) => run.resultado === "EM_ANDAMENTO"),
    );
  }

  statusSnapshot(): Promise<SyncStatusSnapshot> {
    const of = (tipo: SyncType) => {
      const ofType = this.runs.filter((run) => run.tipo === tipo);
      const lastComplete = ofType
        .filter(
          (run) => run.resultado === "SUCESSO" || run.resultado === "PARCIAL",
        )
        .at(-1);
      return {
        latestResult: ofType.at(-1)?.resultado ?? null,
        lastCompleteEnd: lastComplete?.terminouEm ?? null,
      };
    };
    return Promise.resolve({
      clientes: of("SINCRONIZACAO_CLIENTES"),
      produtos: of("SINCRONIZACAO_PRODUTOS"),
      titulos: of("SINCRONIZACAO_TITULOS"),
    });
  }
}
