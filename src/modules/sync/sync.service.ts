import type {
  OrigemTitulo,
  ResultadoRegistro,
  StatusCliente,
  StatusTitulo,
  TipoRegistro,
} from "../../shared/database/generated/enums.js";
import type {
  ErpCliente,
  ErpPage,
  ErpPageQuery,
  ErpProduto,
  ErpTitulo,
} from "../../shared/erp/erp-client.schemas.js";
import type {
  ErpClient,
  ErpReadOptions,
} from "../../shared/erp/erp-client.service.js";
import {
  ErpIndisponivelError,
  ErpRecusouError,
} from "../../shared/erp/erp-client.service.js";
import { describeCycle, RESULT_SEVERITY } from "./sync-runs.js";

// Keeps clients, products (BACK-03), and receivables (BACK-04) in the portal up
// to date with the ERP, and describes the recorded runs.

export const PAGE_SIZE = 50;

export type SyncType = Extract<
  TipoRegistro,
  "SINCRONIZACAO_CLIENTES" | "SINCRONIZACAO_PRODUTOS" | "SINCRONIZACAO_TITULOS"
>;

/** Cycles per page of `GET /sync/registros`. */
export const RUN_PAGE_SIZE = 20;

export interface TituloKey {
  numero: string;
  parcela: number;
}

export interface TituloData extends TituloKey {
  clienteId: string;
  pedidoErp: string;
  valorCentavos: number;
  emissao: Date;
  vencimento: Date;
  pagamento: Date | null;
  status: StatusTitulo;
  origem: OrigemTitulo;
  atualizadoNoErpEm: Date | null;
}

export type ModoCarga = "COMPLETA" | "INCREMENTAL";

/** One stored run row, as the run list reads it. */
export interface RunRecord {
  tipo: SyncType;
  iniciouEm: Date;
  resultado: ResultadoRegistro;
  itensLidos: number;
  detalhe: string | null;
  relatorio: unknown;
}

export interface CyclePage {
  /** Number of cycles (distinct starts). */
  total: number;
  /** The page's cycles, newest first; each one's rows. */
  ciclos: RunRecord[][];
  /** Start of the first SUCESSO run of each type, to deduce full loads. */
  primeiroSucesso: Partial<Record<SyncType, Date>>;
}

export interface SyncRunItem {
  iniciouEm: Date;
  tipo: string;
  resultado: ResultadoRegistro;
  resultadoTexto: string;
  detalhe: string;
}

export interface SyncRunPage {
  itens: SyncRunItem[];
  total: number;
  pagina: number;
  tamanhoPagina: typeof RUN_PAGE_SIZE;
}

export interface ClienteData {
  codigoErp: string;
  razaoSocial: string;
  cnpj: string;
  cidade: string;
  uf: string;
  segmento: string;
  codigoVendedor: string;
  limiteCreditoCentavos: number;
  status: StatusCliente;
  atualizadoNoErpEm: Date;
}

export interface ProdutoData {
  codigoErp: string;
  descricao: string;
  categoria: string;
  unidade: string;
  precoTabelaCentavos: number;
  ativo: boolean;
  atualizadoNoErpEm: Date;
}

/** An item that could not be written: its ERP code and a safe reason. */
export interface SkippedItem {
  codigo: string;
  motivo: string;
}

// What a run records; the last four fields go to the row's report.
export interface RunOutcome {
  resultado: ResultadoRegistro;
  itensLidos: number;
  itensIgnorados: SkippedItem[];
  erros: number;
  pendencias: number;
  /** Safe failure detail: an error name and status, never a key or body. */
  detalhe: string | null;
  modo: ModoCarga;
  itensAlterados: number;
  esperouPorLimite: boolean;
  segundosAguardandoLimite: number;
}

export interface TypeStatus {
  latestResult: ResultadoRegistro | null;
  lastSuccessEnd: Date | null;
}

export interface SyncStatusSnapshot {
  clientes: TypeStatus;
  produtos: TypeStatus;
  titulos: TypeStatus;
}

export interface RunIds {
  clientes: string;
  produtos: string;
  titulos: string;
}

export interface SyncRepository {
  findClientes(codes: string[]): Promise<ClienteData[]>;
  findProdutos(codes: string[]): Promise<ProdutoData[]>;
  /** Writes one page in one transaction. */
  saveClientes(rows: ClienteData[]): Promise<void>;
  saveProdutos(rows: ProdutoData[]): Promise<void>;
  deactivateClientesExcept(codes: string[]): Promise<number>;
  deactivateProdutosExcept(codes: string[]): Promise<number>;
  /** Portal ids of the clients with these ERP codes (unknown codes are left out). */
  findClienteIds(
    codigosErp: string[],
  ): Promise<{ codigoErp: string; id: string }[]>;
  findTitulos(keys: TituloKey[]): Promise<TituloData[]>;
  /** Writes one page of receivables in one transaction, by numero + parcela. */
  saveTitulos(rows: TituloData[]): Promise<void>;
  /** Receivables in the portal whose key is not among these; nothing changes. */
  countTitulosExcept(keys: TituloKey[]): Promise<number>;
  /** One page of scheduled cycles (rows sharing a start), newest first. */
  listCycles(pagina: number, tamanho: number): Promise<CyclePage>;
  /** Writes one client under the lock; false when a run is in progress. */
  saveClienteOnDemand(row: ClienteData, now: Date): Promise<boolean>;
  /** Makes one client inactive under the lock; false when a run is in progress. */
  deactivateClienteOnDemand(codigo: string, now: Date): Promise<boolean>;
  /** Start of the last SUCESSO run of the type (PARCIAL and FALHA never count). */
  lastSuccessfulStart(tipo: SyncType): Promise<Date | null>;
  /** Takes the lock and opens the two run rows, or returns null when busy. */
  startRun(now: Date): Promise<RunIds | null>;
  finishRun(
    id: string,
    outcome: RunOutcome & { terminouEm: Date },
  ): Promise<void>;
  isRunInProgress(now: Date): Promise<boolean>;
  statusSnapshot(): Promise<SyncStatusSnapshot>;
}

/** The part of the application logger the sync uses. */
export interface SyncLogger {
  info(object: object, message: string): void;
  warn(object: object, message: string): void;
  error(object: object, message: string): void;
}

export interface SyncStatus {
  ultimaSincronizacaoOk: Date | null;
  ultimoResultado: ResultadoRegistro | null;
  ultimaSincronizacaoOkPorTipo: {
    clientes: Date | null;
    produtos: Date | null;
    titulos: Date | null;
  };
}

export class SyncInProgressError extends Error {
  constructor() {
    super("A synchronization is already in progress.");
    this.name = "SyncInProgressError";
  }
}

export class ClienteNotFoundInErpError extends Error {
  constructor(readonly codigo: string) {
    super("The ERP has no client with this code.");
    this.name = "ClienteNotFoundInErpError";
  }
}

class FullLoadIncompleteError extends Error {
  constructor(read: number, total: number, totalChanged: boolean) {
    super(
      `Full load incomplete: read ${String(read)} items, the ERP reported ${String(total)}${totalChanged ? " and its total changed between pages" : ""}; nothing was made inactive.`,
    );
    this.name = "FullLoadIncompleteError";
  }
}

interface SyncServiceOptions {
  erpClient: ErpClient;
  repository: SyncRepository;
  now?: () => Date;
  logger?: SyncLogger;
}

export function toClienteData(cliente: ErpCliente): ClienteData {
  return {
    codigoErp: cliente.codigo,
    razaoSocial: cliente.razaoSocial,
    cnpj: cliente.cnpj,
    cidade: cliente.cidade,
    uf: cliente.uf,
    segmento: cliente.segmento,
    codigoVendedor: cliente.vendedor,
    limiteCreditoCentavos: cliente.limiteCreditoCentavos,
    status: cliente.status,
    atualizadoNoErpEm: new Date(cliente.atualizadoEm),
  };
}

export function toProdutoData(produto: ErpProduto): ProdutoData {
  return {
    codigoErp: produto.codigo,
    descricao: produto.descricao,
    categoria: produto.categoria,
    unidade: produto.unidade,
    precoTabelaCentavos: produto.precoTabelaCentavos,
    ativo: produto.ativo,
    atualizadoNoErpEm: new Date(produto.atualizadoEm),
  };
}

export function toTituloData(
  titulo: ErpTitulo,
  parcela: number,
  clienteId: string,
): TituloData {
  return {
    numero: String(titulo.numero),
    parcela,
    clienteId,
    pedidoErp: String(titulo.pedidoErp),
    valorCentavos: titulo.valorCentavos,
    emissao: new Date(titulo.emissao),
    vencimento: new Date(titulo.vencimento),
    pagamento: titulo.pagamento === null ? null : new Date(titulo.pagamento),
    status: titulo.status,
    origem: "ERP",
    atualizadoNoErpEm: new Date(titulo.atualizadoEm),
  };
}

function sameValues<T>(stored: T, incoming: T): boolean {
  return (Object.keys(incoming as object) as (keyof T)[]).every((key) => {
    const left = stored[key];
    const right = incoming[key];
    return left instanceof Date && right instanceof Date
      ? left.getTime() === right.getTime()
      : left === right;
  });
}

function errorCode(error: unknown): string | null {
  return error instanceof Error &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : null;
}

// The only Prisma codes an ERP item's own data can cause in these tables:
// a unique value already used (CNPJ), a text longer than its column (uf), and
// a number out of its column's range. The item is skipped and the next one can
// still be written. Every other failure, including temporary ones such as
// P2024, P2028 and P2034, stops the run so that no item is lost.
const DATA_ERROR_CODES = new Set(["P2002", "P2000", "P2020"]);

function isDataError(error: unknown): boolean {
  const code = errorCode(error);
  return code !== null && DATA_ERROR_CODES.has(code);
}

function safeReason(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown failure.";
  const code = errorCode(error);
  return code === null ? error.name : `${error.name} ${code}`;
}

function safeDetail(error: unknown): string {
  if (error instanceof FullLoadIncompleteError) return error.message;
  if (!(error instanceof Error)) return "Unknown failure.";
  const status =
    "status" in error && typeof error.status === "number"
      ? ` (status ${String(error.status)})`
      : "";
  // What the ERP actually did: the status it answered, or the cause of an
  // unavailable ERP (no answer, refused key, invalid answer).
  let erpStatus = "";
  if (error instanceof ErpRecusouError) {
    erpStatus = `, ERP status ${String(error.erpStatus)}`;
  } else if (error instanceof ErpIndisponivelError && error.causa) {
    erpStatus =
      error.causa.tipo === "INDISPONIVEL"
        ? `, ERP status ${String(error.causa.erpStatus)}`
        : `, cause ${error.causa.tipo}`;
  }
  const code = errorCode(error);
  const statuses = status === "" ? "" : `${status.slice(0, -1)}${erpStatus})`;
  return `${error.name}${code === null ? "" : ` ${code}`}${statuses}`;
}

const silentLogger: SyncLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

interface FullLoadEnd {
  alterados: number;
  log?: Record<string, number>;
}

/** A page's ERP items turned into rows to write, and items that cannot be. */
interface PreparedPage<TData> {
  rows: TData[];
  skipped: SkippedItem[];
}

interface TypeHandler<TErp, TData> {
  tipo: SyncType;
  list(query: ErpPageQuery, options: ErpReadOptions): Promise<ErpPage<TErp>>;
  /** The item's identity in the ERP, for the full-load completeness check. */
  readKey(item: TErp): string;
  prepare(items: TErp[]): Promise<PreparedPage<TData>>;
  /** The row's identity in the portal and its label in the report. */
  keyOf(row: TData): string;
  labelOf(row: TData): string;
  find(rows: TData[]): Promise<TData[]>;
  save(rows: TData[]): Promise<void>;
  /** Clients and products refuse an empty full load; receivables accept it. */
  fullLoadNeedsItems: boolean;
  /** Runs after a complete full load: the rows it changed, and log fields. */
  afterFullLoad(rows: TData[]): Promise<FullLoadEnd>;
}

// The next run asks for changes since this long before the last SUCESSO
// start, which also covers a small clock difference with the ERP.
const INCREMENTAL_MARGIN_MS = 5 * 60 * 1000;

interface PageWrite {
  saved: number;
  skipped: SkippedItem[];
}

// "1/3", "01/03", and "1 de 3" all give 1 (the spreadsheet diagnosis found
// the last two forms); anything else has no installment number.
const PARCELA = /^\s*(\d+)\s*(?:\/|de)\s*\d+\s*$/i;

export function parseParcela(value: string): number | null {
  const match = PARCELA.exec(value);
  return match?.[1] === undefined ? null : Number(match[1]);
}

function tituloKey(key: TituloKey): string {
  return `${key.numero}|${String(key.parcela)}`;
}

function emptyOutcome(): RunOutcome {
  return {
    resultado: "SUCESSO",
    itensLidos: 0,
    itensAlterados: 0,
    itensIgnorados: [],
    erros: 0,
    pendencias: 0,
    detalhe: null,
    modo: "INCREMENTAL",
    esperouPorLimite: false,
    segundosAguardandoLimite: 0,
  };
}

export class SyncService {
  private readonly erpClient: ErpClient;
  private readonly repository: SyncRepository;
  private readonly now: () => Date;
  private readonly logger: SyncLogger;

  constructor({ erpClient, repository, now, logger }: SyncServiceOptions) {
    this.erpClient = erpClient;
    this.repository = repository;
    this.now = now ?? (() => new Date());
    this.logger = logger ?? silentLogger;
  }

  async runOnce(): Promise<{ skipped: boolean }> {
    const ids = await this.repository.startRun(this.now());
    if (ids === null) {
      return { skipped: true };
    }

    await this.runType(ids.clientes, {
      tipo: "SINCRONIZACAO_CLIENTES",
      list: (query, options) => this.erpClient.listClientes(query, options),
      readKey: (item) => item.codigo,
      prepare: (items) =>
        Promise.resolve({ rows: items.map(toClienteData), skipped: [] }),
      keyOf: (row) => row.codigoErp,
      labelOf: (row) => row.codigoErp,
      find: (rows) =>
        this.repository.findClientes(rows.map((row) => row.codigoErp)),
      save: (rows) => this.repository.saveClientes(rows),
      fullLoadNeedsItems: true,
      afterFullLoad: async (rows) => ({
        alterados: await this.repository.deactivateClientesExcept(
          rows.map((row) => row.codigoErp),
        ),
      }),
    });
    await this.runType(ids.produtos, {
      tipo: "SINCRONIZACAO_PRODUTOS",
      list: (query, options) => this.erpClient.listProdutos(query, options),
      readKey: (item) => item.codigo,
      prepare: (items) =>
        Promise.resolve({ rows: items.map(toProdutoData), skipped: [] }),
      keyOf: (row) => row.codigoErp,
      labelOf: (row) => row.codigoErp,
      find: (rows) =>
        this.repository.findProdutos(rows.map((row) => row.codigoErp)),
      save: (rows) => this.repository.saveProdutos(rows),
      fullLoadNeedsItems: true,
      afterFullLoad: async (rows) => ({
        alterados: await this.repository.deactivateProdutosExcept(
          rows.map((row) => row.codigoErp),
        ),
      }),
    });
    await this.runType(ids.titulos, {
      tipo: "SINCRONIZACAO_TITULOS",
      list: (query, options) => this.erpClient.listTitulos(query, options),
      readKey: (item) => `${String(item.numero)}|${item.parcela}`,
      prepare: (items) => this.prepareTitulos(items),
      keyOf: (row) => tituloKey(row),
      labelOf: (row) => `${row.numero} ${String(row.parcela)}`,
      find: (rows) => this.repository.findTitulos(rows),
      save: (rows) => this.repository.saveTitulos(rows),
      fullLoadNeedsItems: false,
      // Receivables missing from a full load stay as they are; only their
      // count is logged.
      afterFullLoad: async (rows) => ({
        alterados: 0,
        log: {
          titulosForaDaCarga: await this.repository.countTitulosExcept(rows),
        },
      }),
    });
    return { skipped: false };
  }

  private async prepareTitulos(
    items: ErpTitulo[],
  ): Promise<PreparedPage<TituloData>> {
    const ids = new Map(
      (
        await this.repository.findClienteIds([
          ...new Set(items.map((item) => item.cliente)),
        ])
      ).map((cliente) => [cliente.codigoErp, cliente.id]),
    );
    const page: PreparedPage<TituloData> = { rows: [], skipped: [] };
    for (const item of items) {
      const codigo = `${String(item.numero)} ${item.parcela}`;
      const parcela = parseParcela(item.parcela);
      const clienteId = ids.get(item.cliente);
      if (parcela === null) {
        page.skipped.push({ codigo, motivo: "invalid installment" });
      } else if (clienteId === undefined) {
        page.skipped.push({ codigo, motivo: "client not in the portal" });
      } else {
        page.rows.push(toTituloData(item, parcela, clienteId));
      }
    }
    return page;
  }

  // Never throws: whatever happens, the other types still run.
  private async runType<TErp, TData>(
    runId: string,
    handler: TypeHandler<TErp, TData>,
  ): Promise<void> {
    const startedAt = this.now();
    const outcome = emptyOutcome();
    let extraLog: Record<string, number> = {};
    let waitedMs = 0;
    const options: ErpReadOptions = {
      onRateLimitWait: (seconds) => {
        waitedMs += seconds * 1000;
      },
    };

    try {
      extraLog = await this.readAndWrite(handler, outcome, options);
      const skipped = outcome.itensIgnorados.length;
      if (skipped > 0) {
        outcome.resultado = "PARCIAL";
        outcome.erros = skipped;
        outcome.pendencias = skipped;
        outcome.detalhe = `${String(skipped)} item(s) skipped; see the report.`;
      }
    } catch (error) {
      outcome.resultado = "FALHA";
      outcome.erros = outcome.itensIgnorados.length + 1;
      outcome.pendencias = outcome.itensIgnorados.length;
      outcome.detalhe = safeDetail(error);
    }
    outcome.esperouPorLimite = waitedMs > 0;
    outcome.segundosAguardandoLimite = Math.ceil(waitedMs / 1000);

    const terminouEm = this.now();
    try {
      await this.repository.finishRun(runId, { ...outcome, terminouEm });
    } catch (error) {
      this.logger.error(
        { sync: { tipo: handler.tipo, detalhe: safeDetail(error) } },
        "Could not record the ERP synchronization result",
      );
    }
    this.log(
      handler.tipo,
      outcome,
      terminouEm.getTime() - startedAt.getTime(),
      extraLog,
    );
  }

  private async readAndWrite<TErp, TData>(
    handler: TypeHandler<TErp, TData>,
    outcome: RunOutcome,
    options: ErpReadOptions,
  ): Promise<Record<string, number>> {
    const lastSuccess = await this.repository.lastSuccessfulStart(handler.tipo);
    const fullLoad = lastSuccess === null;
    outcome.modo = fullLoad ? "COMPLETA" : "INCREMENTAL";
    const since =
      lastSuccess === null
        ? null
        : new Date(lastSuccess.getTime() - INCREMENTAL_MARGIN_MS);
    const readKeys = new Set<string>();
    const readRows: TData[] = [];
    let firstTotal: number | null = null;
    let totalChanged = false;
    let pagina = 1;
    let totalPaginas = 1;

    do {
      const query: ErpPageQuery = { pagina, tamanho: PAGE_SIZE };
      if (since !== null) query.atualizadoDesde = since.toISOString();
      const page = await handler.list(query, options);
      totalPaginas = page.totalPaginas;
      firstTotal ??= page.total;
      totalChanged ||= page.total !== firstTotal;

      outcome.itensLidos += page.dados.length;
      for (const item of page.dados) readKeys.add(handler.readKey(item));
      const prepared = await handler.prepare(page.dados);
      outcome.itensIgnorados.push(...prepared.skipped);
      readRows.push(...prepared.rows);

      const stored = new Map(
        (await handler.find(prepared.rows)).map((row) => [
          handler.keyOf(row),
          row,
        ]),
      );
      const changed = prepared.rows.filter((row) => {
        const current = stored.get(handler.keyOf(row));
        return current === undefined || !sameValues(current, row);
      });
      const written = await this.writePage(handler, changed);
      outcome.itensAlterados += written.saved;
      outcome.itensIgnorados.push(...written.skipped);
      pagina += 1;
    } while (pagina <= totalPaginas);

    if (fullLoad) {
      const total = firstTotal;
      // The ERP's ordering is not documented: if items moved between pages,
      // or nothing came back, "missing" items may still exist in the ERP.
      const empty = handler.fullLoadNeedsItems && readKeys.size === 0;
      if (empty || totalChanged || readKeys.size !== total) {
        throw new FullLoadIncompleteError(readKeys.size, total, totalChanged);
      }
      const end = await handler.afterFullLoad(readRows);
      outcome.itensAlterados += end.alterados;
      return end.log ?? {};
    }
    return {};
  }

  // One transaction per page; when it fails because of an item's data, the
  // items are written one by one and only the failing ones are skipped.
  private async writePage<TData>(
    handler: {
      save(rows: TData[]): Promise<void>;
      labelOf(row: TData): string;
    },
    rows: TData[],
  ): Promise<PageWrite> {
    if (rows.length === 0) return { saved: 0, skipped: [] };
    try {
      await handler.save(rows);
      return { saved: rows.length, skipped: [] };
    } catch (error) {
      if (!isDataError(error)) throw error;
    }

    const result: PageWrite = { saved: 0, skipped: [] };
    for (const row of rows) {
      try {
        await handler.save([row]);
        result.saved += 1;
      } catch (error) {
        if (!isDataError(error)) throw error;
        result.skipped.push({
          codigo: handler.labelOf(row),
          motivo: safeReason(error),
        });
      }
    }
    return result;
  }

  private log(
    tipo: SyncType,
    outcome: RunOutcome,
    duracaoMs: number,
    extra: Record<string, number>,
  ): void {
    const entry = {
      sync: {
        tipo,
        resultado: outcome.resultado,
        modo: outcome.modo,
        itensLidos: outcome.itensLidos,
        itensAlterados: outcome.itensAlterados,
        itensIgnorados: outcome.itensIgnorados.length,
        segundosAguardandoLimite: outcome.segundosAguardandoLimite,
        ...extra,
        duracaoMs,
        detalhe: outcome.detalhe,
      },
    };
    if (outcome.resultado === "SUCESSO") {
      this.logger.info(entry, "ERP synchronization finished");
    } else {
      this.logger.warn(entry, "ERP synchronization did not fully succeed");
    }
  }

  async syncCliente(
    codigo: string,
  ): Promise<{ codigo: string; status: StatusCliente }> {
    if (await this.repository.isRunInProgress(this.now())) {
      throw new SyncInProgressError();
    }

    let cliente: ErpCliente;
    try {
      cliente = await this.erpClient.getCliente(codigo);
    } catch (error) {
      if (error instanceof ErpRecusouError && error.erpStatus === 404) {
        if (
          !(await this.repository.deactivateClienteOnDemand(codigo, this.now()))
        ) {
          throw new SyncInProgressError();
        }
        throw new ClienteNotFoundInErpError(codigo);
      }
      throw error;
    }

    const data = toClienteData(cliente);
    // Checked again under the lock: a scheduled run may have started while
    // the ERP was being read.
    if (!(await this.repository.saveClienteOnDemand(data, this.now()))) {
      throw new SyncInProgressError();
    }
    return { codigo: data.codigoErp, status: data.status };
  }

  async status(): Promise<SyncStatus> {
    const snapshot = await this.repository.statusSnapshot();
    const types = [snapshot.clientes, snapshot.produtos, snapshot.titulos];

    const ends = types.map((type) => type.lastSuccessEnd);
    const ultimaSincronizacaoOk = ends.every((end) => end !== null)
      ? new Date(Math.min(...ends.map((end) => end.getTime())))
      : null;

    const results = types
      .map((type) => type.latestResult)
      .filter((result): result is ResultadoRegistro => result !== null);
    const ultimoResultado =
      results.length === 0
        ? null
        : results.reduce((worse, result) =>
            RESULT_SEVERITY[result] > RESULT_SEVERITY[worse] ? result : worse,
          );

    return {
      ultimaSincronizacaoOk,
      ultimoResultado,
      ultimaSincronizacaoOkPorTipo: {
        clientes: snapshot.clientes.lastSuccessEnd,
        produtos: snapshot.produtos.lastSuccessEnd,
        titulos: snapshot.titulos.lastSuccessEnd,
      },
    };
  }

  async listRuns(pagina: number): Promise<SyncRunPage> {
    const page = await this.repository.listCycles(pagina, RUN_PAGE_SIZE);
    return {
      itens: page.ciclos.map((rows) =>
        describeCycle(rows, page.primeiroSucesso),
      ),
      total: page.total,
      pagina,
      tamanhoPagina: RUN_PAGE_SIZE,
    };
  }
}
