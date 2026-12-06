import {
  type Cell,
  rowKind,
  type Sheet,
  type SheetRow,
  SPREADSHEETS,
  type SpreadsheetName,
  type Spreadsheets,
} from "./read-spreadsheets.js";

// Cleaning of the legacy history (DATA-03): applies the DATA-02 rules that do
// not depend on the ERP, in memory. Nothing is printed, written to a file, or
// written to the database; DATA-04 links the result to the ERP and loads it.

// ---------- result types ----------

export type StatusTitulo = "EM_ABERTO" | "VENCIDO" | "PAGO";

export type ProblemaCorrigido =
  | "dates in different formats"
  | "values with a decimal comma"
  | "values written with a dot"
  | "currency symbol removed"
  | "status written in different ways"
  | "outdated status"
  | "client codes out of pattern"
  | "CNPJ in different formats"
  | "quantity written with a unit";

export type MotivoDescarte =
  | "total line"
  | "reversed receivable"
  | "ERP is the source"
  | "duplicate"
  | "divergent duplicate";

export type MotivoPendencia =
  | "unknown date format"
  | "missing value"
  | "value written with words"
  | "unreadable value"
  | "unknown status"
  | "paid without payment date"
  | "invalid CNPJ"
  | "invalid client code"
  | "client without code or CNPJ"
  | "zero or fractional quantity"
  | "item without product"
  | "item without client"
  | "missing order number"
  | "missing receivable number"
  | "unknown installment";

/** Where a row came from: the file and the row number Excel shows. */
export interface Origem {
  arquivo: string;
  linhaPlanilha: number;
}

/** Lookup data only: DATA-04 uses it to find the ERP client (PRD 7.7). */
export interface ClienteLimpo extends Origem {
  codigo: string | null;
  cnpj: string | null;
  nome: string;
}

export interface PedidoItemLimpo extends Origem {
  numero: string;
  /** Position of the item in its order after duplicates are removed. */
  linha: number;
  /** Calendar day, `yyyy-mm-dd`. */
  data: string;
  clienteCodigo: string | null;
  /** The client as typed, when it is not a code; DATA-04 links it. */
  clienteNome: string | null;
  vendedorNome: string | null;
  produto: string;
  quantidade: number;
  /** Unit written next to the quantity (`10 cx`); DATA-04 checks it. */
  unidadeEscrita: string | null;
  precoUnitarioCentavos: number;
  totalCentavos: number;
  cancelado: boolean;
  divergente: boolean;
}

export interface TituloLimpo extends Origem {
  numero: string;
  clienteCodigo: string | null;
  pedidoErp: string | null;
  parcela: number;
  valorCentavos: number;
  emissao: string;
  vencimento: string;
  pagamento: string | null;
  status: StatusTitulo;
  divergente: boolean;
}

export interface Correcao extends Origem {
  problema: ProblemaCorrigido;
}

export type Descarte = DescarteSimples | DescarteDivergente;

export interface DescarteSimples extends Origem {
  motivo: Exclude<MotivoDescarte, "divergent duplicate">;
}

/**
 * A copy that differs from the kept row of its key. It keeps its own cells so
 * DATA-04 still has both versions when the ERP does not have the record.
 */
export interface DescarteDivergente extends Origem {
  motivo: "divergent duplicate";
  /** The kept row of the same key. */
  duplicataDe: Origem;
  /** The original cells, kept in memory only; never print or save them. */
  celulas: Record<string, Cell>;
}

export interface Pendencia extends Origem {
  motivos: MotivoPendencia[];
  /** The original cells, kept in memory only; never print or save them. */
  celulas: Record<string, Cell>;
}

export interface CleanResult {
  clientes: ClienteLimpo[];
  clientLookupRows: Pick<ClienteLimpo, "codigo" | "cnpj">[];
  pedidos: PedidoItemLimpo[];
  titulos: TituloLimpo[];
  correcoes: Correcao[];
  descartes: Descarte[];
  pendencias: Pendencia[];
}

export interface FileSummary {
  arquivo: string;
  lidas: number;
  emBranco: number;
  limpas: number;
  corrigidas: number;
  descartadas: number;
  pendentes: number;
  correcoes: Partial<Record<ProblemaCorrigido, number>>;
  descartes: Partial<Record<MotivoDescarte, number>>;
  pendencias: Partial<Record<MotivoPendencia, number>>;
}

// ---------- cell helpers ----------

function text(cell: Cell | undefined): string {
  if (cell?.kind === "text") return cell.value.trim();
  if (cell?.kind === "number") return String(cell.value);
  return "";
}

/** The text as written, spaces included, to tell whether it changed. */
function rawText(cell: Cell | undefined): string {
  return cell?.kind === "text" ? cell.value : text(cell);
}

const EMPTY: Cell = { kind: "empty" };

function isEmpty(cell: Cell | undefined): boolean {
  return cell === undefined || cell.kind === "empty";
}

/** Lowercase, without accents, and with single spaces. */
export function normalizeWords(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- dates ----------

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const DAY_IN_MS = 86_400_000;
const EXCEL_SERIAL = /^\d{5}$/;
const DAY_FIRST = /^(\d{2})([/.-])(\d{2})\2(\d{4}|\d{2})$/;
const YEAR_FIRST = /^(\d{4})-(\d{2})-(\d{2})$/;
const USUAL_TEXT_DATE = /^\d{2}\/\d{2}\/\d{4}$/;

function isoDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

function calendarDay(year: number, month: number, day: number): string | null {
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  const exists =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  return exists ? isoDay(time) : null;
}

/** A calendar day as `yyyy-mm-dd`, or null when the form is unknown. */
export function parseDate(cell: Cell): string | null {
  if (cell.kind === "date") return isoDay(cell.value.getTime());
  const value = text(cell);
  if (EXCEL_SERIAL.test(value)) {
    return isoDay(EXCEL_EPOCH + Number(value) * DAY_IN_MS);
  }
  const dayFirst = DAY_FIRST.exec(value);
  if (dayFirst) {
    const [, day = "", separator = "", month = "", year = ""] = dayFirst;
    // Only `dd/mm/yy` uses a two-digit year, always from the 2000s.
    if (year.length === 2 && separator !== "/") return null;
    const fullYear = year.length === 2 ? 2000 + Number(year) : Number(year);
    return calendarDay(fullYear, Number(month), Number(day));
  }
  const yearFirst = YEAR_FIRST.exec(value);
  if (yearFirst) {
    const [, year = "", month = "", day = ""] = yearFirst;
    return calendarDay(Number(year), Number(month), Number(day));
  }
  return null;
}

// ---------- money ----------

const CURRENCY = /^R\$\s*/;
const DECIMAL_COMMA = /^(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})$/;
const THOUSANDS_DOT = /^\d{1,3}(?:\.\d{3})+$/;
const DECIMAL_POINT = /^(\d+)\.(\d{1,2})$/;
const DIGITS = /^\d+$/;

function toCents(whole: string, fraction: string): number {
  return (
    Number(whole.replace(/\./g, "")) * 100 + Number(fraction.padEnd(2, "0"))
  );
}

/** Integer cents (RN-13), or null when the value cannot be read safely. */
export function parseMoney(cell: Cell): number | null {
  if (cell.kind === "number") return Math.round(cell.value * 100);
  if (cell.kind !== "text") return null;
  const { negative, value } = moneyText(cell.value);

  let cents: number | null = null;
  const comma = DECIMAL_COMMA.exec(value);
  const point = DECIMAL_POINT.exec(value);
  if (comma) {
    cents = toCents(comma[1] ?? "", comma[2] ?? "");
  } else if (THOUSANDS_DOT.test(value) || DIGITS.test(value)) {
    cents = toCents(value, "");
  } else if (point) {
    cents = toCents(point[1] ?? "", point[2] ?? "");
  }
  if (cents === null) return null;
  return negative ? -cents : cents;
}

/** The text without `R$` and the minus sign, written before or after `R$`. */
function moneyText(written: string): { negative: boolean; value: string } {
  let value = written.trim();
  let negative = value.startsWith("-");
  if (negative) value = value.slice(1).trim();
  value = value.replace(CURRENCY, "");
  if (!negative && value.startsWith("-")) {
    negative = true;
    value = value.slice(1).trim();
  }
  return { negative, value };
}

/** Why a money value that `parseMoney` cannot read goes to the pending list. */
function moneyPendingReason(cell: Cell): MotivoPendencia {
  if (cell.kind !== "text") {
    return cell.kind === "date" ? "unreadable value" : "missing value";
  }
  const { value } = moneyText(cell.value);
  if (value === "") return "missing value";
  return /\p{L}/u.test(value) ? "value written with words" : "unreadable value";
}

function moneyProblems(cell: Cell | undefined): ProblemaCorrigido[] {
  if (cell?.kind !== "text") return [];
  const value = cell.value.trim().replace(/^-/, "").trim();
  const problems: ProblemaCorrigido[] = [];
  if (CURRENCY.test(value)) problems.push("currency symbol removed");
  if (value.includes(",")) {
    problems.push("values with a decimal comma");
  } else if (THOUSANDS_DOT.test(value) || DECIMAL_POINT.test(value)) {
    problems.push("values written with a dot");
  }
  return problems;
}

// ---------- statuses ----------

const RECEIVABLE_STATUSES: Record<string, StatusTitulo | "ESTORNADO"> = {
  pago: "PAGO",
  "em aberto": "EM_ABERTO",
  vencido: "VENCIDO",
  estornado: "ESTORNADO",
};

const ORDER_CANCELLED: Record<string, boolean> = {
  faturado: false,
  cancelado: true,
};

const USUAL_SPELLINGS = new Set([
  "Pago",
  "Em aberto",
  "Vencido",
  "Faturado",
  "Cancelado",
]);

export function receivableStatus(
  value: string,
): StatusTitulo | "ESTORNADO" | null {
  return RECEIVABLE_STATUSES[normalizeWords(value)] ?? null;
}

export function orderCancelled(value: string): boolean | null {
  return ORDER_CANCELLED[normalizeWords(value)] ?? null;
}

// ---------- client codes, CNPJ, installments ----------

const CLIENT_CODE = /^\s*(\p{L})\s*(\d+)\s*$/u;
/** Every real client code starts with this letter. */
const CLIENT_CODE_LETTER = "C";
const CLIENT_CODE_DIGITS = 4;
const MASKED_CNPJ = /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/;
const CNPJ_TEXT = /^[\d.\-/\s]+$/;

/**
 * `C` and four digits (`c012` becomes `C0012`). Another letter (`x12`) is a
 * typo and returns null.
 */
export function normalizeClientCode(value: string): string | null {
  const [, letter = "", digits = ""] = CLIENT_CODE.exec(value) ?? [];
  if (digits === "" || letter.toUpperCase() !== CLIENT_CODE_LETTER) {
    return null;
  }
  return `${CLIENT_CODE_LETTER}${digits.padStart(CLIENT_CODE_DIGITS, "0")}`;
}

/** One letter followed by digits, whatever the letter. */
function looksLikeClientCode(value: string): boolean {
  return CLIENT_CODE.test(value);
}

/** 14 digits, adding the leading zeros an Excel number loses. */
export function normalizeCnpj(cell: Cell): string | null {
  if (cell.kind === "number") {
    const digits = String(cell.value);
    return /^\d{1,14}$/.test(digits) ? digits.padStart(14, "0") : null;
  }
  const value = text(cell);
  if (!CNPJ_TEXT.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  return digits.length === 14 ? digits : null;
}

/** The number before `/` or `de` (`1/2` and `1 de 2` are installment 1). */
export function installmentNumber(value: string): number | null {
  const match = /^\s*(\d+)\s*(?:\/|\s+de\s+)\s*\d+\s*$|^\s*(\d+)\s*$/i.exec(
    value,
  );
  const number = Number(match?.[1] ?? match?.[2] ?? "");
  return match && number > 0 ? number : null;
}

// ---------- quantities ----------

export interface Quantity {
  quantidade: number;
  unidadeEscrita: string | null;
}

const QUANTITY_COMMA = /^(\d+),0+$/;
const QUANTITY_UNIT = /^(\d+)\s*(\p{L}+)$/u;

/** A positive whole quantity, or null for zero, negative, or fractional. */
export function parseQuantity(cell: Cell): Quantity | null {
  if (cell.kind === "number") {
    return Number.isInteger(cell.value) && cell.value > 0
      ? { quantidade: cell.value, unidadeEscrita: null }
      : null;
  }
  const value = text(cell);
  const digits = DIGITS.exec(value) ?? QUANTITY_COMMA.exec(value);
  const withUnit = QUANTITY_UNIT.exec(value);
  const number = Number(digits?.[1] ?? digits?.[0] ?? withUnit?.[1] ?? "");
  if (!(number > 0)) return null;
  return { quantidade: number, unidadeEscrita: withUnit?.[2] ?? null };
}

function quantityProblems(cell: Cell | undefined): ProblemaCorrigido[] {
  if (cell?.kind !== "text") return [];
  const value = cell.value.trim();
  if (QUANTITY_COMMA.test(value)) return ["values with a decimal comma"];
  if (QUANTITY_UNIT.test(value)) return ["quantity written with a unit"];
  return [];
}

// ---------- rows ----------

type Outcome<T> =
  | { kind: "clean"; value: T; problems: ProblemaCorrigido[] }
  | { kind: "discard"; motivo: DescarteSimples["motivo"] }
  | { kind: "pending"; motivos: MotivoPendencia[] };

class Problems<T extends string> {
  private readonly items = new Set<T>();
  add(...items: T[]): void {
    for (const item of items) this.items.add(item);
  }
  list(): T[] {
    return [...this.items];
  }
  get size(): number {
    return this.items.size;
  }
}

function dateProblem(
  cell: Cell | undefined,
  usual: (cell: Cell) => boolean,
): ProblemaCorrigido[] {
  return cell === undefined || isEmpty(cell) || usual(cell)
    ? []
    : ["dates in different formats"];
}

function statusProblem(cell: Cell | undefined): ProblemaCorrigido[] {
  return cell?.kind === "text" && !USUAL_SPELLINGS.has(cell.value)
    ? ["status written in different ways"]
    : [];
}

function codeProblem(raw: string, code: string | null): ProblemaCorrigido[] {
  return code !== null && raw !== code ? ["client codes out of pattern"] : [];
}

// ---------- clients ----------

type CleanClient = Omit<ClienteLimpo, keyof Origem>;

function cleanClient(row: SheetRow): Outcome<CleanClient> {
  const pending = new Problems<MotivoPendencia>();
  const problems = new Problems<ProblemaCorrigido>();

  const rawCode = rawText(row.cells["Cód."]);
  const hasCode = rawCode.trim() !== "";
  const codigo = hasCode ? normalizeClientCode(rawCode) : null;
  if (hasCode && codigo === null) pending.add("invalid client code");
  problems.add(...codeProblem(rawCode, codigo));

  const cnpjCell = row.cells.CNPJ ?? EMPTY;
  const cnpj = isEmpty(cnpjCell) ? null : normalizeCnpj(cnpjCell);
  if (!isEmpty(cnpjCell) && cnpj === null) pending.add("invalid CNPJ");
  if (
    cnpj !== null &&
    !(cnpjCell.kind === "text" && MASKED_CNPJ.test(cnpjCell.value.trim()))
  ) {
    problems.add("CNPJ in different formats");
  }

  if (!hasCode && isEmpty(cnpjCell)) {
    pending.add("client without code or CNPJ");
  }
  if (pending.size > 0) return { kind: "pending", motivos: pending.list() };
  return {
    kind: "clean",
    value: { codigo, cnpj, nome: text(row.cells["Razão Social"]) },
    problems: problems.list(),
  };
}

// ---------- order items ----------

type CleanItem = Omit<PedidoItemLimpo, keyof Origem | "linha" | "divergente">;

function cleanOrderItem(row: SheetRow): Outcome<CleanItem> {
  const pending = new Problems<MotivoPendencia>();
  const problems = new Problems<ProblemaCorrigido>();

  const numero = text(row.cells["Nº Pedido"]);
  if (numero === "") pending.add("missing order number");

  const dateCell = row.cells.Data ?? EMPTY;
  const data = parseDate(dateCell);
  if (data === null) pending.add("unknown date format");
  problems.add(...dateProblem(dateCell, (cell) => cell.kind === "date"));

  const rawClient = rawText(row.cells.Cliente);
  const clienteCodigo = normalizeClientCode(rawClient);
  // A code with another letter is a typo, not a client name.
  const invalidCode = clienteCodigo === null && looksLikeClientCode(rawClient);
  if (invalidCode) pending.add("invalid client code");
  const clienteNome =
    clienteCodigo === null && !invalidCode ? rawClient.trim() : "";
  if (clienteCodigo === null && !invalidCode && clienteNome === "") {
    pending.add("item without client");
  }
  problems.add(...codeProblem(rawClient, clienteCodigo));

  const produto = text(row.cells.Produto).toUpperCase();
  if (produto === "") pending.add("item without product");

  const quantityCell = row.cells.Qtd ?? EMPTY;
  const quantity = parseQuantity(quantityCell);
  if (quantity === null) pending.add("zero or fractional quantity");
  problems.add(...quantityProblems(quantityCell));

  const priceCell = row.cells["Preço Unit."] ?? EMPTY;
  const precoUnitarioCentavos = parseMoney(priceCell);
  if (precoUnitarioCentavos === null) {
    pending.add(moneyPendingReason(priceCell));
  }
  problems.add(...moneyProblems(priceCell));

  const cancelado = orderCancelled(text(row.cells.Status));
  if (cancelado === null) pending.add("unknown status");
  problems.add(...statusProblem(row.cells.Status));

  if (
    pending.size > 0 ||
    data === null ||
    quantity === null ||
    precoUnitarioCentavos === null ||
    cancelado === null
  ) {
    return { kind: "pending", motivos: pending.list() };
  }
  const vendedor = text(row.cells.Vendedor);
  return {
    kind: "clean",
    value: {
      numero,
      data,
      clienteCodigo,
      clienteNome: clienteCodigo === null ? clienteNome : null,
      vendedorNome: vendedor === "" ? null : vendedor,
      produto,
      quantidade: quantity.quantidade,
      unidadeEscrita: quantity.unidadeEscrita,
      precoUnitarioCentavos,
      // The Total column is a formula without a saved value.
      totalCentavos: quantity.quantidade * precoUnitarioCentavos,
      cancelado,
    },
    problems: problems.list(),
  };
}

// ---------- receivables ----------

/** From this day the ERP is the source of receivables. */
const ERP_RECEIVABLES_FROM = "2026-10-01";

type CleanReceivable = Omit<TituloLimpo, keyof Origem | "divergente">;

function cleanReceivable(row: SheetRow): Outcome<CleanReceivable> {
  const pending = new Problems<MotivoPendencia>();
  const problems = new Problems<ProblemaCorrigido>();
  const usualDate = (cell: Cell) =>
    cell.kind === "text" && USUAL_TEXT_DATE.test(cell.value.trim());

  const rawStatus = text(row.cells.status);
  const writtenStatus = receivableStatus(rawStatus);
  if (writtenStatus === "ESTORNADO") {
    return { kind: "discard", motivo: "reversed receivable" };
  }

  const issueCell = row.cells.data_emissao ?? EMPTY;
  const emissao = parseDate(issueCell);
  if (emissao === null) {
    pending.add("unknown date format");
  } else if (emissao >= ERP_RECEIVABLES_FROM) {
    return { kind: "discard", motivo: "ERP is the source" };
  }

  const numero = text(row.cells.id_titulo);
  if (numero === "") pending.add("missing receivable number");

  const rawClient = rawText(row.cells.id_cliente);
  const clienteCodigo =
    rawClient.trim() === "" ? null : normalizeClientCode(rawClient);
  if (rawClient.trim() !== "" && clienteCodigo === null) {
    pending.add("invalid client code");
  }
  problems.add(...codeProblem(rawClient, clienteCodigo));

  const pedidoErp = text(row.cells.num_pedido);

  const parcela = installmentNumber(text(row.cells.parcela));
  if (parcela === null) pending.add("unknown installment");

  const valueCell = row.cells.valor ?? EMPTY;
  const valorCentavos = parseMoney(valueCell);
  if (valorCentavos === null) pending.add(moneyPendingReason(valueCell));
  problems.add(...moneyProblems(valueCell));

  const dueCell = row.cells.data_vencimento ?? EMPTY;
  const vencimento = parseDate(dueCell);
  if (vencimento === null) pending.add("unknown date format");

  const paymentCell = row.cells.data_pagamento ?? EMPTY;
  const pagamento = isEmpty(paymentCell) ? null : parseDate(paymentCell);
  if (!isEmpty(paymentCell) && pagamento === null) {
    pending.add("unknown date format");
  }
  for (const cell of [issueCell, dueCell, paymentCell]) {
    problems.add(...dateProblem(cell, usualDate));
  }

  let status: StatusTitulo | null = writtenStatus;
  if (status === null) {
    pending.add("unknown status");
  } else if (pagamento !== null && status !== "PAGO") {
    status = "PAGO";
    problems.add("outdated status");
  } else if (status === "PAGO" && isEmpty(paymentCell)) {
    pending.add("paid without payment date");
  }
  problems.add(...statusProblem(row.cells.status));

  if (
    pending.size > 0 ||
    emissao === null ||
    vencimento === null ||
    parcela === null ||
    valorCentavos === null ||
    status === null
  ) {
    return { kind: "pending", motivos: pending.list() };
  }
  return {
    kind: "clean",
    value: {
      numero,
      clienteCodigo,
      pedidoErp: pedidoErp === "" ? null : pedidoErp,
      parcela,
      valorCentavos,
      emissao,
      vencimento,
      pagamento,
      status,
    },
    problems: problems.list(),
  };
}

// ---------- cleaning ----------

interface Cleaned<T> {
  origem: Origem;
  value: T;
  problems: ProblemaCorrigido[];
  /** In memory only, for the copy discarded as a divergent duplicate. */
  celulas: Record<string, Cell>;
}

interface Collector {
  descartes: Descarte[];
  pendencias: Pendencia[];
}

function cleanSheet<T>(
  sheet: Sheet,
  cleanRow: (row: SheetRow) => Outcome<T>,
  collector: Collector,
): Cleaned<T>[] {
  const cleaned: Cleaned<T>[] = [];
  for (const row of sheet.rows) {
    const kind = rowKind(sheet, row);
    if (kind === "blank") continue;
    const origem = { arquivo: sheet.file, linhaPlanilha: row.rowNumber };
    if (kind === "total") {
      collector.descartes.push({ ...origem, motivo: "total line" });
      continue;
    }
    const outcome = cleanRow(row);
    if (outcome.kind === "discard") {
      collector.descartes.push({ ...origem, motivo: outcome.motivo });
    } else if (outcome.kind === "pending") {
      collector.pendencias.push({
        ...origem,
        motivos: outcome.motivos,
        celulas: { ...row.cells },
      });
    } else {
      cleaned.push({
        origem,
        value: outcome.value,
        problems: outcome.problems,
        celulas: { ...row.cells },
      });
    }
  }
  return cleaned;
}

/**
 * Keeps the first clean row of each key. Copies equal in `compare` are
 * discarded as duplicates; when any copy differs, the kept row is divergent
 * and the differing copy is discarded with the kept row and its own cells.
 */
function removeDuplicates<T>(
  rows: Cleaned<T>[],
  key: (value: T) => string,
  compare: (value: T) => string,
  collector: Collector,
): (Cleaned<T> & { divergente: boolean })[] {
  const kept = new Map<string, Cleaned<T> & { divergente: boolean }>();
  for (const row of rows) {
    const first = kept.get(key(row.value));
    if (first === undefined) {
      kept.set(key(row.value), { ...row, divergente: false });
      continue;
    }
    if (compare(first.value) === compare(row.value)) {
      collector.descartes.push({ ...row.origem, motivo: "duplicate" });
      continue;
    }
    first.divergente = true;
    collector.descartes.push({
      ...row.origem,
      motivo: "divergent duplicate",
      duplicataDe: first.origem,
      celulas: row.celulas,
    });
  }
  return [...kept.values()];
}

function removeRepeatedClients(
  rows: Cleaned<CleanClient>[],
  collector: Collector,
): Cleaned<CleanClient>[] {
  const codes = new Set<string>();
  const cnpjs = new Set<string>();
  return rows.filter(({ origem, value }) => {
    const repeated =
      (value.codigo !== null && codes.has(value.codigo)) ||
      (value.cnpj !== null && cnpjs.has(value.cnpj));
    if (value.codigo !== null) codes.add(value.codigo);
    if (value.cnpj !== null) cnpjs.add(value.cnpj);
    if (repeated) collector.descartes.push({ ...origem, motivo: "duplicate" });
    return !repeated;
  });
}

const FILE_ORDER: string[] = [
  SPREADSHEETS.clientes.file,
  SPREADSHEETS.pedidos.file,
  SPREADSHEETS.titulos.file,
];

function byRow(a: Origem, b: Origem): number {
  return (
    FILE_ORDER.indexOf(a.arquivo) - FILE_ORDER.indexOf(b.arquivo) ||
    a.linhaPlanilha - b.linhaPlanilha
  );
}

export function cleanSpreadsheets(sheets: Spreadsheets): CleanResult {
  const collector: Collector = { descartes: [], pendencias: [] };
  const correcoes: Correcao[] = [];
  const recordCorrections = ({ origem, problems }: Cleaned<unknown>) => {
    for (const problema of problems) correcoes.push({ ...origem, problema });
  };

  const clientRows = cleanSheet(sheets.clientes, cleanClient, collector);
  const clients = removeRepeatedClients(clientRows, collector);
  clients.forEach(recordCorrections);

  const items = removeDuplicates(
    cleanSheet(sheets.pedidos, cleanOrderItem, collector),
    (item) => `${item.numero}|${item.produto}`,
    (item) =>
      `${String(item.quantidade)}|${String(item.precoUnitarioCentavos)}`,
    collector,
  ).sort((a, b) => byRow(a.origem, b.origem));
  items.forEach(recordCorrections);

  const receivables = removeDuplicates(
    cleanSheet(sheets.titulos, cleanReceivable, collector),
    (titulo) => `${titulo.numero}|${String(titulo.parcela)}`,
    (titulo) => String(titulo.valorCentavos),
    collector,
  ).sort((a, b) => byRow(a.origem, b.origem));
  receivables.forEach(recordCorrections);

  // Items keep their order of rows, so `numero + linha` is the same on every
  // run with the same files (RN-16).
  const nextLine = new Map<string, number>();
  const pedidos = items.map(({ origem, value, divergente }) => {
    const linha = (nextLine.get(value.numero) ?? 0) + 1;
    nextLine.set(value.numero, linha);
    return { ...origem, ...value, linha, divergente };
  });

  return {
    clientes: clients.map(({ origem, value }) => ({ ...origem, ...value })),
    clientLookupRows: clientRows.map(({ value: { codigo, cnpj } }) => ({
      codigo,
      cnpj,
    })),
    pedidos,
    titulos: receivables.map(({ origem, value, divergente }) => ({
      ...origem,
      ...value,
      divergente,
    })),
    correcoes: correcoes.sort(byRow),
    descartes: collector.descartes.sort(byRow),
    pendencias: collector.pendencias.sort(byRow),
  };
}

// ---------- summary ----------

const SHEET_ORDER: SpreadsheetName[] = ["clientes", "pedidos", "titulos"];

function countBy<T extends string>(values: T[]): Partial<Record<T, number>> {
  const counts: Partial<Record<T, number>> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

/** Counts only, by file; safe to print. */
export function summarizeCleaning(
  sheets: Spreadsheets,
  result: CleanResult,
): FileSummary[] {
  return SHEET_ORDER.map((name) => {
    const sheet = sheets[name];
    const arquivo = SPREADSHEETS[name].file;
    const inFile = <T extends Origem>(items: T[]) =>
      items.filter((item) => item.arquivo === arquivo);
    const blank = sheet.rows.filter(
      (row) => rowKind(sheet, row) === "blank",
    ).length;
    const correcoes = inFile(result.correcoes);
    const pendencias = inFile(result.pendencias);
    const descartes = inFile(result.descartes);
    return {
      arquivo,
      lidas: sheet.rows.length - blank,
      emBranco: blank,
      limpas: inFile<Origem>(result[name]).length,
      corrigidas: new Set(correcoes.map((item) => item.linhaPlanilha)).size,
      descartadas: descartes.length,
      pendentes: pendencias.length,
      correcoes: countBy(correcoes.map((item) => item.problema)),
      descartes: countBy(descartes.map((item) => item.motivo)),
      pendencias: countBy(pendencias.flatMap((item) => item.motivos)),
    };
  });
}
