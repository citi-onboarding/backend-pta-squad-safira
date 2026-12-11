import {
  expiredContractDate,
  type ContractTermReader,
} from "../../shared/contracts/expired-contract.js";
import type {
  CreditPosition,
  CreditReceivable,
  UnbilledOrderCandidate,
} from "../../shared/credit/available-credit.js";
import {
  calcularLimiteDisponivel,
  listSentErpOrderNumbers,
  somarPedidosNaoFaturados,
} from "../../shared/credit/available-credit.js";
import { businessDate } from "../../shared/credit/business-date.js";
import { cnpjSearchDigits } from "../../shared/database/cnpj-search-digits.js";
import type {
  SituacaoDocumento,
  StatusCliente,
  StatusPedido,
  TipoDocumento,
} from "../../shared/database/generated/enums.js";
import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { HttpProblem } from "../../shared/http/problem.js";
import { translateErpRefusal } from "./erp-refusal-messages.js";
import type {
  ErpPedido,
  ErpTitulo,
} from "../../shared/erp/erp-client.schemas.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import type { ErpReadOptions } from "../../shared/erp/erp-client.service.js";
import {
  ErpIndisponivelError,
  ErpLimiteDeUsoError,
  ErpRecusouError,
  erpRetryDelayMs,
} from "../../shared/erp/erp-client.service.js";
import { toCreditReceivable } from "../../shared/erp/erp-receivables.js";
import {
  canAccessClient,
  clientPortfolioFilter,
} from "../../shared/http/require-role.js";
import type {
  ClientPortfolioFilter,
  PortfolioUser,
} from "../../shared/http/require-role.js";
import {
  OPEN_DRAFT_PROBLEM_TYPES,
  ORDER_MAX_LINES,
  ORDER_MAX_QUANTITY,
  ORDER_PAGE_SIZE,
} from "./orders.schemas.js";
import type {
  Order,
  OrderListQuery,
  OrderPage,
  OrderProblemCode,
  OrderSalespeople,
  SetItemsBody,
} from "./orders.schemas.js";

/** The signed-in user who opens, reads, or changes an order. */
export interface OrderUser extends PortfolioUser {
  id: string;
}

/** Portfolio of a user who may see clients: `{}` means every portfolio. */
export type PortfolioFilter = NonNullable<ClientPortfolioFilter>;

export interface OrderClientRecord {
  id: string;
  codigoErp: string;
  razaoSocial: string;
  status: StatusCliente;
  codigoVendedor: string;
  limiteCreditoCentavos: number;
}

export interface OrderProductRecord {
  id: string;
  codigoErp: string;
  descricao: string;
  unidade: string;
  precoTabelaCentavos: number;
  ativo: boolean;
}

export interface OrderRecord {
  chaveEnvio: string;
  id: string;
  numero: number;
  status: StatusPedido;
  totalCentavos: number;
  numeroErp: string | null;
  criadoEm: Date;
  atualizadoEm: Date;
  cliente: OrderClientRecord;
  criadoPor: { id: string; nome: string };
  itens: {
    produtoId: string;
    codigoErp: string;
    descricao: string;
    unidade: string;
    quantidade: number;
    precoUnitarioCentavos: number;
    subtotalCentavos: number;
  }[];
  historico: {
    de: StatusPedido | null;
    para: StatusPedido;
    usuario: { id: string; nome: string };
    motivo: string | null;
    em: Date;
  }[];
}

export interface NewOrderLine {
  produtoId: string;
  quantidade: number;
  precoUnitarioCentavos: number;
  subtotalCentavos: number;
}

export interface ReplaceItemsInput {
  orderId: string;
  usuarioId: string;
  lines: NewOrderLine[];
  totalCentavos: number;
  /**
   * Status after the change, decided on the locked row; null when the
   * status does not accept item changes.
   */
  nextStatus: (current: StatusPedido) => StatusPedido | null;
}

/** What the order list asks the database for (BACK-10). */
export interface OrderListCriteria {
  /** The clients' portfolio: `{}` for every portfolio. */
  filter: PortfolioFilter;
  clienteId?: string | undefined;
  status?: StatusPedido | undefined;
  /** Matched against part of the client's company name and ERP code. */
  texto?: string | undefined;
  /** Matched against part of the client's CNPJ, stored as digits only. */
  digitosCnpj?: string | undefined;
  skip: number;
  take: number;
}

/** One order of the list, with its client and the user who opened it. */
export interface OrderListRecord {
  id: string;
  numero: number;
  status: StatusPedido;
  totalCentavos: number;
  numeroErp: string | null;
  criadoEm: Date;
  cliente: {
    id: string;
    codigoErp: string;
    razaoSocial: string;
    codigoVendedor: string;
  };
  criadoPor: { id: string; nome: string };
}

/** After this long in ENVIANDO, another request may take the send over. */
const SUBMISSION_LEASE_MS = 180_000;

const SUBMISSION_START_STATUSES = [
  "RASCUNHO",
  "BLOQUEADO_POR_CREDITO",
  "ERRO_DE_ENVIO",
] as const;
type SubmissionStartStatus = (typeof SUBMISSION_START_STATUSES)[number];

function isSubmissionStartStatus(
  status: StatusPedido | null,
): status is SubmissionStartStatus {
  return SUBMISSION_START_STATUSES.some((candidate) => candidate === status);
}

export interface LockSubmissionInput {
  /** As read: the lock is taken only while its status and time still match. */
  order: OrderRecord;
  usuarioId: string;
  now: Date;
}

export interface FinishSubmissionInput {
  orderId: string;
  expectedUpdatedAt: Date;
  usuarioId: string;
  status: StatusPedido;
  motivo?: string;
  numeroErp?: string;
  chaveEnvio?: string;
  prices?: { totalCentavos: number; lines: NewOrderLine[] };
}

interface DraftDocument {
  arquivo: string;
  clienteId: string | null;
  enviadoPorId: string;
  tipo: TipoDocumento;
  situacao: SituacaoDocumento;
}

export interface CreateDocumentDraftInput {
  clienteId: string;
  usuarioId: string;
  documentoId: string;
  confirmadoEm: Date;
  requireEligibleDocument: (document: DraftDocument | null) => DraftDocument;
}

export interface OrdersRepository extends ContractTermReader {
  lockSubmission(input: LockSubmissionInput): Promise<boolean>;
  finishSubmission(input: FinishSubmissionInput): Promise<boolean>;
  /** Looks the client up inside the portfolio; null outside it. */
  findClient(
    id: string,
    filter: PortfolioFilter,
  ): Promise<OrderClientRecord | null>;
  /**
   * Returns the RASCUNHO of this client and user, or creates one with its
   * first history entry. Serialized per client and user.
   */
  findOrCreateDraft(
    clienteId: string,
    usuarioId: string,
  ): Promise<{ id: string; created: boolean }>;
  createDocumentDraft(input: CreateDocumentDraftInput): Promise<string>;
  findOrder(id: string): Promise<OrderRecord | null>;
  findProducts(ids: string[]): Promise<OrderProductRecord[]>;
  /** Replaces the items on the locked order row. */
  replaceItems(input: ReplaceItemsInput): Promise<"replaced" | "not-editable">;
  /** ERP receivables of the client that are not paid. */
  findUnpaidReceivables(clienteId: string): Promise<CreditReceivable[]>;
  /** Name of the active salesperson user with this code, if there is one. */
  findSalespersonName(codigoVendedor: string): Promise<string | null>;
  /** The client's orders that may reserve credit (BACK-07). */
  findUnbilledOrderCandidates(
    clienteId: string,
  ): Promise<UnbilledOrderCandidate[]>;
  /** Order numbers found in saved ERP receivables. */
  findInvoicedOrderNumbers(numerosErp: string[]): Promise<string[]>;
  /**
   * Blocks an ENVIANDO order and writes its history in one transaction.
   * Returns false without writing if the status or expected timestamp differs.
   */
  blockForCredit(input: BlockForCreditInput): Promise<boolean>;
  /** One page of orders, newest first, ties by id, and the matching total. */
  listOrders(
    criteria: OrderListCriteria,
  ): Promise<{ orders: OrderListRecord[]; total: number }>;
  /** Names of the active salesperson users with these codes. */
  findSalespersonNames(codes: string[]): Promise<Map<string, string>>;
  /** Salesperson codes of the clients that have at least one order. */
  listSalespersonCodesWithOrders(): Promise<string[]>;
}

export interface BlockForCreditInput {
  orderId: string;
  expectedUpdatedAt: Date;
  usuarioId: string;
  motivo: string;
  novaChaveEnvio?: string;
}

/** What the credit check reads from the ERP (BACK-07). */
export type ErpCreditReader = Pick<ErpClient, "getCliente" | "listTitulos">;

/** The client's status in the ERP, or that the ERP no longer has it. */
export type StatusClienteErp =
  "ATIVO" | "BLOQUEADO" | "INATIVO" | "NAO_ENCONTRADO_NO_ERP";

/** Result of the credit check that BACK-08 runs before sending an order. */
export interface ConferenciaCredito {
  podeEnviar: boolean;
  motivo:
    null | "CLIENTE_NAO_ATIVO" | "CONTRATO_VENCIDO" | "CREDITO_INSUFICIENTE";
  statusClienteErp: StatusClienteErp;
  /** Null when the client is not ATIVO: no credit was computed. */
  credito: CreditPosition | null;
  totalCentavos: number;
  /** Total minus available credit; 0 when it fits, null when not computed. */
  excedenteCentavos: number | null;
  /** Latest contract end, only with CONTRATO_VENCIDO (S3T15). */
  contratoVencidoEm?: string;
}

/**
 * The order list is not allowed (403): a salesperson sent the `vendedor`
 * filter, or the user has no portfolio.
 */
export class OrderListForbiddenError extends Error {
  constructor(
    message = "A salesperson cannot filter the order list by salesperson.",
  ) {
    super(message);
    this.name = "OrderListForbiddenError";
  }
}

export class PedidoNaoEstaEnviandoError extends Error {
  constructor() {
    super("The credit check runs only on an order in ENVIANDO.");
    this.name = "PedidoNaoEstaEnviandoError";
  }
}

/** Reason of the block by credit in the status history (RN-03). */
export const MOTIVO_BLOQUEIO_POR_CREDITO = "Total acima do limite disponível";
export const MOTIVO_ENVIO_ANTERIOR_NAO_CONFIRMADO =
  "Total acima do limite disponível; o envio anterior não pôde ser confirmado no ERP.";
// The ERP order does not match the portal items (Luana's review of PR #40).
export const motivoErpQuantidadeDivergente = (numero: number) =>
  `O pedido Nº ERP ${String(numero)} tem quantidade diferente da do portal.`;
export const motivoErpItemAMais = (numero: number) =>
  `O pedido Nº ERP ${String(numero)} tem item que não está no portal.`;
export const MOTIVO_PRODUTO_INDISPONIVEL_ENVIO_NAO_CONFIRMADO =
  "Produto indisponível no ERP; o envio anterior não pôde ser confirmado no ERP.";
// The other outcomes before the ERP create call after an inconclusive scan
// (follow-up on PR #40, 2026-12-04).
export const MOTIVO_CLIENTE_NAO_ATIVO_ENVIO_NAO_CONFIRMADO =
  "Cliente não ativo no ERP; o envio anterior não pôde ser confirmado no ERP.";
export const MOTIVO_CONTRATO_VENCIDO_ENVIO_NAO_CONFIRMADO =
  "Contrato vencido; o envio anterior não pôde ser confirmado no ERP.";
export const MOTIVO_PRECOS_MUDARAM_ENVIO_NAO_CONFIRMADO =
  "Preços mudaram no ERP; o envio anterior não pôde ser confirmado no ERP.";
export const MOTIVO_ERP_NAO_CONFERIDO_ENVIO_NAO_CONFIRMADO =
  "Não foi possível conferir o ERP; o envio anterior não pôde ser confirmado no ERP.";
export const MOTIVO_FALHA_INTERNA_ENVIO_NAO_CONFIRMADO =
  "Falha interna antes do envio ao ERP; o envio anterior não pôde ser confirmado no ERP.";
// An ERP 422 that may refuse the repeat of an order the ERP already holds
// (Bia's review of PR #40, 2026-12-05).
export const MOTIVO_ERP_RECUSOU_ENVIO_NAO_CONFIRMADO =
  "O ERP recusou o pedido; o envio anterior não pôde ser confirmado no ERP.";

/**
 * The ERP could not be read completely, so credit was not checked and the
 * order must not be sent. BACK-08 answers it with 503 CREDITO_NAO_CONFERIDO.
 */
export class CreditoNaoConferidoError extends Error {
  constructor(options?: { cause: unknown }) {
    super(
      "Credit could not be checked because the ERP could not be read.",
      options,
    );
    this.name = "CreditoNaoConferidoError";
  }
}

// Every page of the client's receivables, 50 at a time (the ERP's largest page).
const ERP_PAGE_SIZE = 50;
const RECONCILIATION_MAX_PAGES = 5;

// found: the ERP has the order. absent: every page was read without a match.
// inconclusive: the scan stopped at its page limit before the last page.
type ErpOrderScan =
  | { kind: "found"; pedido: ErpPedido }
  | { kind: "absent" }
  | { kind: "inconclusive" };

// These statuses apply the order total in the after-order amount.
const STATUSES_WITH_OWN_TOTAL: readonly StatusPedido[] = [
  "RASCUNHO",
  "BLOQUEADO_POR_CREDITO",
  "AGUARDANDO_FINANCEIRO",
];

/** A client or order that does not exist or is outside the portfolio. */
export class OrderNotFoundError extends Error {
  constructor(what: "Client" | "Order") {
    super(`${what} not found.`);
    this.name = "OrderNotFoundError";
  }
}

/** An order rule (422) or a status that does not accept changes (409). */
export class OrderRuleError extends Error {
  constructor(
    readonly codigo: OrderProblemCode,
    message: string,
    readonly produtoId?: string,
  ) {
    super(message);
    this.name = "OrderRuleError";
  }
}

const documentDraftMessages = {
  DOCUMENTO_NAO_ENCONTRADO: "The document does not exist or is not visible.",
  DOCUMENTO_JA_CONFIRMADO: "The document is already confirmed.",
  DOCUMENTO_INVALIDO:
    "The document must be a purchase order awaiting confirmation.",
  DOCUMENTO_DE_OUTRO_CLIENTE: "The document belongs to a different client.",
} as const;

export function documentDraftProblem(
  codigo: keyof typeof documentDraftMessages,
) {
  const conflict = codigo === "DOCUMENTO_JA_CONFIRMADO";
  return new HttpProblem(
    conflict ? 409 : 422,
    conflict ? "Conflict" : "Unprocessable Content",
    documentDraftMessages[codigo],
    OPEN_DRAFT_PROBLEM_TYPES[codigo],
    { codigo },
  );
}

function requireDraftDocument(
  document: DraftDocument | null,
  user: OrderUser,
  clientId: string,
): DraftDocument {
  if (
    !document ||
    (user.papel !== "GERENTE" && document.enviadoPorId !== user.id)
  ) {
    throw documentDraftProblem("DOCUMENTO_NAO_ENCONTRADO");
  }
  if (document.situacao === "CONFIRMADO") {
    throw documentDraftProblem("DOCUMENTO_JA_CONFIRMADO");
  }
  if (
    document.tipo !== "PEDIDO" ||
    document.situacao !== "AGUARDANDO_CONFIRMACAO"
  ) {
    throw documentDraftProblem("DOCUMENTO_INVALIDO");
  }
  if (document.clienteId !== clientId) {
    throw documentDraftProblem("DOCUMENTO_DE_OUTRO_CLIENTE");
  }
  return document;
}

// Only a draft, or an order the credit check sent back, accepts new items;
// either way it becomes a draft again. Any other order is being sent, was
// sent, or waits for finance, so its items must not change (RN-07).
const EDITABLE_STATUSES: readonly StatusPedido[] = [
  "RASCUNHO",
  "BLOQUEADO_POR_CREDITO",
];

export function statusAfterItemChange(
  status: StatusPedido,
): StatusPedido | null {
  return EDITABLE_STATUSES.includes(status) ? "RASCUNHO" : null;
}

function notEditable(): OrderRuleError {
  return new OrderRuleError(
    "STATUS_NAO_EDITAVEL",
    "Only RASCUNHO and BLOQUEADO_POR_CREDITO orders accept item changes.",
  );
}

// subtotalCentavos and totalCentavos are Int columns (DATA-01). The quantity
// and line limits do not keep an order below this, so the service checks it
// before writing instead of letting the database fail with a 500.
const MAX_STORED_CENTAVOS = 2_147_483_647;

function amountTooLarge(produtoId?: string): OrderRuleError {
  return new OrderRuleError(
    "VALOR_ACIMA_DO_PERMITIDO",
    produtoId === undefined
      ? `The order total would be above ${String(MAX_STORED_CENTAVOS)} cents, the largest amount stored.`
      : `The line subtotal would be above ${String(MAX_STORED_CENTAVOS)} cents, the largest amount stored.`,
    produtoId,
  );
}

function validQuantity(quantidade: number): boolean {
  return (
    Number.isInteger(quantidade) &&
    quantidade >= 1 &&
    quantidade <= ORDER_MAX_QUANTITY
  );
}

function invalidQuantity(produtoId: string): OrderRuleError {
  return new OrderRuleError(
    "QUANTIDADE_INVALIDA",
    `Quantities must be whole numbers from 1 to ${String(ORDER_MAX_QUANTITY)}, also after summing lines of the same product.`,
    produtoId,
  );
}

/**
 * One line per product (RN-06), in the order of the request. Every line and
 * every sum must be a whole number from 1 to 9999.
 */
function sumLines(itens: SetItemsBody["itens"]): Map<string, number> {
  const lines = new Map<string, number>();
  for (const { produtoId, quantidade } of itens) {
    if (!validQuantity(quantidade)) throw invalidQuantity(produtoId);
    lines.set(produtoId, (lines.get(produtoId) ?? 0) + quantidade);
  }
  for (const [produtoId, quantidade] of lines) {
    if (!validQuantity(quantidade)) throw invalidQuantity(produtoId);
  }
  return lines;
}

type SubmissionErp = Pick<
  ErpClient,
  "listPedidos" | "listProdutos" | "criarPedido"
>;
type SubmissionCode =
  | "JA_EM_ENVIO"
  | "ENVIO_NAO_PERMITIDO"
  | "PEDIDO_SEM_ITENS"
  | "CONTRATO_VENCIDO"
  | "CLIENTE_NAO_ATIVO"
  | "CREDITO_INSUFICIENTE"
  | "PRECOS_MUDARAM"
  | "PRODUTO_INDISPONIVEL"
  | "ERP_RECUSOU"
  | "ERRO_DE_ENVIO"
  | "CREDITO_NAO_CONFERIDO"
  | "PRECOS_NAO_CONFERIDOS";
const submissionProblems = {
  JA_EM_ENVIO: [409, "Conflict", "order-already-sending"],
  ENVIO_NAO_PERMITIDO: [409, "Conflict", "order-submission-not-allowed"],
  PEDIDO_SEM_ITENS: [422, "Unprocessable Content", "order-without-items"],
  PRODUTO_INDISPONIVEL: [
    422,
    "Unprocessable Content",
    "order-product-unavailable",
  ],
  PRECOS_NAO_CONFERIDOS: [
    503,
    "Service Unavailable",
    "order-prices-unavailable",
  ],
  CONTRATO_VENCIDO: [422, "Unprocessable Content", "order-contract-expired"],
  CLIENTE_NAO_ATIVO: [
    422,
    "Unprocessable Content",
    "order-customer-not-active",
  ],
  CREDITO_INSUFICIENTE: [
    422,
    "Unprocessable Content",
    "insufficient-order-credit",
  ],
  PRECOS_MUDARAM: [409, "Conflict", "order-prices-changed"],
  ERP_RECUSOU: [422, "Unprocessable Content", "erp-rejected-order"],
  ERRO_DE_ENVIO: [502, "Bad Gateway", "order-submission-failed"],
  CREDITO_NAO_CONFERIDO: [
    503,
    "Service Unavailable",
    "order-credit-unavailable",
  ],
} as const;

function submissionProblem(
  codigo: SubmissionCode,
  detail: string,
  extensions: Record<string, unknown> = {},
): HttpProblem {
  const [status, title, slug] = submissionProblems[codigo];
  return new HttpProblem(
    status,
    title,
    detail,
    "https://distrilux.dev/problems/" + slug,
    { codigo, ...extensions },
  );
}

// With finance or decided: never sent again (PM decision, 2026-12-03).
// APROVADO must not be accepted before the approved total is recorded.
const SUBMISSION_NOT_ALLOWED_STATUSES: readonly StatusPedido[] = [
  "AGUARDANDO_FINANCEIRO",
  "APROVADO",
  "RECUSADO",
];

/**
 * The 409 for an order that cannot take the submission lock. JA_EM_ENVIO is
 * only for a send in progress (statusPedido ENVIANDO); a concurrent change
 * that wins the lock race is also another request working on the order.
 */
function submissionConflict(status: StatusPedido) {
  if (SUBMISSION_NOT_ALLOWED_STATUSES.includes(status)) {
    return submissionProblem(
      "ENVIO_NAO_PERMITIDO",
      "The order status does not allow a submission.",
      { statusPedido: status },
    );
  }
  return submissionProblem(
    "JA_EM_ENVIO",
    "Another request is sending the order.",
    { statusPedido: "ENVIANDO" },
  );
}

/** Products missing or inactive in the ERP price list (BACK-08). */
class ProdutoIndisponivelError extends Error {
  constructor(readonly produtos: { produto: string; descricao: string }[]) {
    super("Order products are missing or inactive in the ERP.");
    this.name = "ProdutoIndisponivelError";
  }
}

/** The ERP order does not have exactly the portal items (PR #40 review). */
class ErpItensDivergentesError extends Error {
  constructor(readonly motivo: string) {
    super("ERP order items do not match the portal order.");
    this.name = "ErpItensDivergentesError";
  }
}

// ERP read, credit, and deadline failures before the create call; any other
// failure is internal and answers 500 (PR #40 review).
function isKnownPreCreateFailure(error: unknown): boolean {
  return (
    error instanceof CreditoNaoConferidoError ||
    error instanceof ErpIndisponivelError ||
    error instanceof ErpLimiteDeUsoError ||
    error instanceof ErpRecusouError
  );
}

function unconfirmedSendReason(attempts: number): string {
  return attempts === 1
    ? "O ERP não confirmou o pedido após 1 tentativa."
    : `O ERP não confirmou o pedido após ${String(attempts)} tentativas.`;
}

function shouldRetrySubmission(
  error: unknown,
): error is ErpIndisponivelError | ErpLimiteDeUsoError {
  return (
    error instanceof ErpLimiteDeUsoError ||
    (error instanceof ErpIndisponivelError &&
      (error.causa?.tipo === "SEM_RESPOSTA" ||
        error.causa?.tipo === "INDISPONIVEL"))
  );
}

/** A send starts from a start status or takes over a stale ENVIANDO. */
function mayTakeSubmissionLock(order: OrderRecord, now: Date): boolean {
  if (isSubmissionStartStatus(order.status)) return true;
  return (
    order.status === "ENVIANDO" &&
    now.getTime() - order.atualizadoEm.getTime() > SUBMISSION_LEASE_MS
  );
}

function previousSubmissionStatus(order: OrderRecord): SubmissionStartStatus {
  const history = [...order.historico].sort(
    (a, b) => b.em.getTime() - a.em.getTime(),
  );
  for (const { de, para } of history) {
    if (para === "ENVIANDO" && isSubmissionStartStatus(de)) return de;
  }
  return "ERRO_DE_ENVIO";
}

function erpSuccess(
  order: OrderRecord,
  sent: ErpPedido,
): Omit<FinishSubmissionInput, "orderId" | "expectedUpdatedAt" | "usuarioId"> {
  const sentItems = new Map(sent.itens.map((item) => [item.produto, item]));
  const portalProducts = new Set(order.itens.map((item) => item.codigoErp));
  if (sent.itens.some((item) => !portalProducts.has(item.produto)))
    throw new ErpItensDivergentesError(motivoErpItemAMais(sent.numero));
  const lines = order.itens.map((item) => {
    const found = sentItems.get(item.codigoErp);
    if (found?.quantidade !== item.quantidade)
      throw new ErpItensDivergentesError(
        motivoErpQuantidadeDivergente(sent.numero),
      );
    return {
      produtoId: item.produtoId,
      quantidade: item.quantidade,
      precoUnitarioCentavos: found.precoUnitarioCentavos,
      subtotalCentavos: found.subtotalCentavos,
    };
  });
  return {
    status: "ENVIADO_AO_ERP",
    numeroErp: String(sent.numero),
    motivo: "Nº ERP " + String(sent.numero),
    prices: { lines, totalCentavos: sent.valorTotalCentavos },
  };
}

export class OrdersService {
  constructor(
    private readonly repository: OrdersRepository,
    private readonly now: () => Date,
    private readonly erp: ErpCreditReader & Partial<SubmissionErp>,
    private readonly logger?: Pick<Logger, "warn">,
    private readonly wait: (ms: number) => Promise<void> = (ms) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ) {}

  /**
   * Checks, in order: client in the portfolio (404), client ATIVO (422),
   * then confirms the document or opens a manual draft.
   */
  async openDraft(
    user: OrderUser,
    clienteId: string,
    documentoId?: string,
  ): Promise<{ order: Order; created: boolean }> {
    const filter = clientPortfolioFilter(user);
    const client =
      filter === null
        ? null
        : await this.repository.findClient(clienteId, filter);
    if (client === null) throw new OrderNotFoundError("Client");
    if (client.status === "BLOQUEADO") {
      throw new OrderRuleError(
        "CLIENTE_BLOQUEADO",
        "The client is blocked and cannot receive a new order.",
      );
    }
    if (client.status === "INATIVO") {
      throw new OrderRuleError(
        "CLIENTE_INATIVO",
        "The client is inactive and cannot receive a new order.",
      );
    }

    if (documentoId !== undefined) {
      const id = await this.repository.createDocumentDraft({
        clienteId: client.id,
        usuarioId: user.id,
        documentoId,
        confirmadoEm: this.now(),
        requireEligibleDocument: (document) =>
          requireDraftDocument(document, user, client.id),
      });
      return { order: await this.toOrder(await this.load(id)), created: true };
    }

    const { id, created } = await this.repository.findOrCreateDraft(
      client.id,
      user.id,
    );
    return { order: await this.toOrder(await this.load(id)), created };
  }

  /**
   * The orders the user can see (RN-08). The portfolio of a salesperson comes
   * from the session; only the manager and finance may choose one.
   */
  async listOrders(user: OrderUser, query: OrderListQuery): Promise<OrderPage> {
    const vendedor = query.vendedor?.trim() ?? "";
    const own = clientPortfolioFilter(user);
    if (own === null) {
      throw new OrderListForbiddenError(
        "Your role does not give access to orders.",
      );
    }
    if (own.codigosVendedor !== undefined && vendedor !== "") {
      throw new OrderListForbiddenError();
    }
    const filter: PortfolioFilter =
      vendedor === "" ? own : { codigosVendedor: [vendedor] };

    const criteria: OrderListCriteria = {
      filter,
      clienteId: query.clienteId,
      status: query.status,
      skip: (query.pagina - 1) * ORDER_PAGE_SIZE,
      take: ORDER_PAGE_SIZE,
    };
    const term = query.cliente?.trim() ?? "";
    if (term !== "") {
      criteria.texto = term;
      criteria.digitosCnpj = cnpjSearchDigits(term);
    }

    const { orders, total } = await this.repository.listOrders(criteria);
    const names = await this.repository.findSalespersonNames([
      ...new Set(orders.map(({ cliente }) => cliente.codigoVendedor)),
    ]);
    return {
      itens: orders.map(
        ({ cliente: { codigoVendedor, ...cliente }, criadoEm, ...order }) => ({
          ...order,
          cliente,
          vendedor: { codigoVendedor, nome: names.get(codigoVendedor) ?? null },
          criadoEm: criadoEm.toISOString(),
        }),
      ),
      total,
      pagina: query.pagina,
      tamanhoPagina: ORDER_PAGE_SIZE,
    };
  }

  /** The portfolios with orders, for the manager's and finance's filter. */
  async listSalespeople(): Promise<OrderSalespeople> {
    const codes = await this.repository.listSalespersonCodesWithOrders();
    const names = await this.repository.findSalespersonNames(codes);
    return codes.map((codigoVendedor) => ({
      codigoVendedor,
      nome: names.get(codigoVendedor) ?? null,
    }));
  }

  async getOrder(user: OrderUser, id: string): Promise<Order> {
    return this.toOrder(await this.accessible(user, id));
  }

  async setItems(
    user: OrderUser,
    id: string,
    body: SetItemsBody,
  ): Promise<Order> {
    const order = await this.accessible(user, id);
    // Checked again on the locked row; this read answers early.
    if (statusAfterItemChange(order.status) === null) throw notEditable();

    const quantities = sumLines(body.itens);
    if (quantities.size > ORDER_MAX_LINES) {
      throw new OrderRuleError(
        "LIMITE_DE_ITENS",
        `An order has at most ${String(ORDER_MAX_LINES)} lines after summing lines of the same product.`,
      );
    }

    const products = new Map(
      (await this.repository.findProducts([...quantities.keys()])).map(
        (product) => [product.id, product],
      ),
    );
    const lines: NewOrderLine[] = [];
    for (const [produtoId, quantidade] of quantities) {
      const product = products.get(produtoId);
      if (product === undefined) {
        throw new OrderRuleError(
          "PRODUTO_NAO_ENCONTRADO",
          "The product does not exist.",
          produtoId,
        );
      }
      if (!product.ativo) {
        throw new OrderRuleError(
          "PRODUTO_INATIVO",
          "The product is inactive and cannot be ordered.",
          produtoId,
        );
      }
      // The price always comes from the product table, never the request.
      lines.push({
        produtoId,
        quantidade,
        precoUnitarioCentavos: product.precoTabelaCentavos,
        subtotalCentavos: quantidade * product.precoTabelaCentavos,
      });
    }

    const tooLargeLine = lines.find(
      (line) => line.subtotalCentavos > MAX_STORED_CENTAVOS,
    );
    if (tooLargeLine !== undefined) {
      throw amountTooLarge(tooLargeLine.produtoId);
    }
    const totalCentavos = lines.reduce(
      (total, line) => total + line.subtotalCentavos,
      0,
    );
    if (totalCentavos > MAX_STORED_CENTAVOS) throw amountTooLarge();

    const result = await this.repository.replaceItems({
      orderId: order.id,
      usuarioId: user.id,
      lines,
      totalCentavos,
      nextStatus: statusAfterItemChange,
    });
    if (result === "not-editable") throw notEditable();
    return this.toOrder(await this.load(order.id));
  }

  /**
   * Submits an accessible order or returns its existing ERP submission. The
   * checks run in this order (design, "Order of the checks"):
   * 1. the status: ENVIADO_AO_ERP returns the order, the finance statuses
   *    answer ENVIO_NAO_PERMITIDO, a send in progress answers JA_EM_ENVIO;
   * 2. an order without items answers PEDIDO_SEM_ITENS, before the lock;
   * 3. the lock; 4. reconciliation; 5. the active customer, the contract
   * (S3T15) and credit on the saved total (BACK-07);
   * 6. the current ERP prices against the confirmed total; 7. the ERP create.
   */
  async submitOrder(
    user: OrderUser,
    id: string,
    body: { totalConfirmadoCentavos: number },
  ): Promise<Order> {
    const now = this.now();
    const prazoFinal = new Date(now.getTime() + 120_000);
    const options = { prazoFinal };
    let initial = await this.accessible(user, id);

    // 1 and 2. The status and an order without items.
    if (this.resolveSubmissionStatus(initial) === "sent")
      return this.toOrder(initial);

    // 3. The lock. A stale ENVIANDO is taken over and reconciled. When the
    // conditional write fails, another request changed the order: read it
    // once more and redo steps 1 and 2 with the current status, then try the
    // lock one last time. No loop: a second failure answers by the saved status.
    const lock = async (order: OrderRecord) =>
      mayTakeSubmissionLock(order, now) &&
      this.repository.lockSubmission({ order, usuarioId: user.id, now });
    if (!(await lock(initial))) {
      initial = await this.accessible(user, id);
      if (initial.status === "ENVIANDO") throw submissionConflict("ENVIANDO");
      if (this.resolveSubmissionStatus(initial) === "sent")
        return this.toOrder(initial);
      if (!(await lock(initial)))
        return this.answerContendedSubmission(await this.accessible(user, id));
    }
    const order = await this.load(id);
    if (
      order.status !== "ENVIANDO" ||
      order.atualizadoEm.getTime() !== now.getTime()
    )
      return this.answerContendedSubmission(order);

    const restoreStatus = previousSubmissionStatus(order);
    let reconciledReplacementKey: string | undefined;
    // A scan that does not finish is also inconclusive: a submission that
    // reconciles starts inconclusive and only a found or absent scan clears it
    // (follow-up on PR #40, 2026-12-04).
    const reconciles =
      initial.status === "ERRO_DE_ENVIO" || initial.status === "ENVIANDO";
    let reconciliationInconclusive = reconciles;
    const submission = { createAttempts: 0 };
    let finalized = false;
    const finish = async (
      data: Omit<
        FinishSubmissionInput,
        "orderId" | "expectedUpdatedAt" | "usuarioId"
      >,
    ) => {
      const chaveEnvio =
        data.chaveEnvio ??
        (EDITABLE_STATUSES.includes(data.status)
          ? reconciledReplacementKey
          : undefined);
      const updated = await this.repository.finishSubmission({
        ...data,
        ...(chaveEnvio === undefined ? {} : { chaveEnvio }),
        orderId: id,
        expectedUpdatedAt: now,
        usuarioId: user.id,
      });
      if (!updated) throw submissionConflict((await this.load(id)).status);
      finalized = true;
    };
    // After an inconclusive scan the ERP may already hold the order under the
    // original key, so no outcome before the create call may make it editable
    // again: it stays in ERRO_DE_ENVIO with that key and locked items, whatever
    // status the sending entry came from (follow-up on PR #40, 2026-12-04).
    const beforeCreate = (motivo: string) =>
      reconciliationInconclusive
        ? { status: "ERRO_DE_ENVIO" as const, motivo }
        : { status: restoreStatus };
    let readingPrices = false;

    try {
      const erp = this.submissionErp();
      // 4. Reconciliation.
      if (reconciles) {
        const scan = await this.findOrderInErp(erp, id, options);
        if (scan.kind === "found") {
          await finish(erpSuccess(order, scan.pedido));
          return await this.toOrder(await this.load(id));
        }
        // Only a complete scan proves the ERP never received the order. An
        // inconclusive scan keeps the original key, so the ERP idempotency
        // returns the existing order instead of creating a duplicate.
        if (scan.kind === "absent") reconciledReplacementKey = randomUUID();
        reconciliationInconclusive = scan.kind === "inconclusive";
      }

      // 5. The active customer, the contract, and credit on the saved total.
      const credit = await this.conferirCredito(
        id,
        user.id,
        options,
        now,
        reconciledReplacementKey,
        !reconciliationInconclusive,
      );
      if (!credit.podeEnviar) {
        if (credit.motivo === "CLIENTE_NAO_ATIVO") {
          await finish(
            beforeCreate(MOTIVO_CLIENTE_NAO_ATIVO_ENVIO_NAO_CONFIRMADO),
          );
          throw submissionProblem(
            "CLIENTE_NAO_ATIVO",
            "The order customer is not active.",
            {
              statusCliente:
                credit.statusClienteErp === "NAO_ENCONTRADO_NO_ERP"
                  ? "NAO_ENCONTRADO"
                  : credit.statusClienteErp,
            },
          );
        }
        if (credit.motivo === "CONTRATO_VENCIDO") {
          // An order from ERRO_DE_ENVIO has locked items: after a complete
          // scan it becomes an editable draft with a new key, as with
          // PRODUTO_INDISPONIVEL (PM review of PR #64).
          await finish(
            reconciliationInconclusive || restoreStatus !== "ERRO_DE_ENVIO"
              ? beforeCreate(MOTIVO_CONTRATO_VENCIDO_ENVIO_NAO_CONFIRMADO)
              : { status: "RASCUNHO", chaveEnvio: randomUUID() },
          );
          throw submissionProblem(
            "CONTRATO_VENCIDO",
            "The customer contract has expired. Renew the contract before submitting the order.",
            { contratoVencidoEm: credit.contratoVencidoEm },
          );
        }
        if (reconciliationInconclusive) {
          // Instead of the editable BLOQUEADO_POR_CREDITO, which BACK-07 did
          // not write (decision on PR #40 review).
          await finish(beforeCreate(MOTIVO_ENVIO_ANTERIOR_NAO_CONFIRMADO));
        }
        finalized = true;
        throw submissionProblem(
          "CREDITO_INSUFICIENTE",
          "The order exceeds the available credit.",
          {
            credito: credit.credito,
            totalCentavos: credit.totalCentavos,
            excedenteCentavos: credit.excedenteCentavos,
          },
        );
      }

      // 6. The current ERP prices against the confirmed total. A different
      // total saves the new prices and asks for confirmation (PM decision).
      readingPrices = true;
      const { prices, changes } = await this.refreshOrderPrices(
        erp,
        order,
        options,
      );
      readingPrices = false;
      const confirmation = body.totalConfirmadoCentavos;
      if (confirmation !== prices.totalCentavos) {
        await finish({
          ...beforeCreate(MOTIVO_PRECOS_MUDARAM_ENVIO_NAO_CONFIRMADO),
          ...(changes.length === 0 ? {} : { prices }),
        });
        throw submissionProblem("PRECOS_MUDARAM", "Order prices changed.", {
          itens: changes,
          totalAnteriorCentavos:
            changes.length === 0 ? confirmation : order.totalCentavos,
          novoTotalCentavos: prices.totalCentavos,
        });
      }

      // 7. The ERP create.
      const sent = await this.createOrderInErp(
        erp,
        order,
        now,
        prazoFinal,
        () => {
          submission.createAttempts += 1;
        },
      );
      await finish(erpSuccess(order, sent));
      return await this.toOrder(await this.load(id));
    } catch (error) {
      if (
        finalized ||
        (error instanceof HttpProblem &&
          (error.extensions.codigo === "JA_EM_ENVIO" ||
            error.extensions.codigo === "ENVIO_NAO_PERMITIDO"))
      ) {
        if (
          submission.createAttempts > 0 &&
          finalized &&
          !(error instanceof HttpProblem)
        ) {
          throw submissionProblem(
            "ERRO_DE_ENVIO",
            "The order submission could not be completed.",
          );
        }
        throw error;
      }
      if (error instanceof PedidoNaoEstaEnviandoError)
        throw submissionConflict((await this.load(id)).status);
      if (error instanceof ProdutoIndisponivelError) {
        // Repeating does not help: the user must remove the items. An order
        // from ERRO_DE_ENVIO has locked items, so it becomes an editable draft
        // with a new key (PM decision, 2026-12-03). This trigger is separate
        // from the rotation after a reconciliation miss.
        // Only a complete scan proves the ERP never received the order; after
        // an inconclusive one it stays locked with the original key.
        await finish(
          reconciliationInconclusive || restoreStatus !== "ERRO_DE_ENVIO"
            ? beforeCreate(MOTIVO_PRODUTO_INDISPONIVEL_ENVIO_NAO_CONFIRMADO)
            : { status: "RASCUNHO", chaveEnvio: randomUUID() },
        );
        throw submissionProblem(
          "PRODUTO_INDISPONIVEL",
          "Order products are missing or inactive in the ERP.",
          { produtos: error.produtos },
        );
      }
      if (error instanceof ErpItensDivergentesError) {
        // A new key would duplicate the order in the ERP, so it stays in
        // ERRO_DE_ENVIO with the original key until fixed in the ERP.
        await finish({ status: "ERRO_DE_ENVIO", motivo: error.motivo });
        throw submissionProblem(
          "ERRO_DE_ENVIO",
          "The ERP order does not match the portal order.",
        );
      }
      if (
        submission.createAttempts > 0 &&
        error instanceof ErpRecusouError &&
        error.erpStatus === 422
      ) {
        const motivo = translateErpRefusal(
          error.erros,
          Object.fromEntries(
            order.itens.map((item) => [item.codigoErp, item.descricao]),
          ),
        );
        // After an inconclusive scan or an unanswered attempt, the ERP may
        // already hold the order under the original key and refuse the repeat
        // (ADR-0007, unverified assumption): a new key would duplicate it.
        await finish(
          reconciliationInconclusive || submission.createAttempts > 1
            ? {
                status: "ERRO_DE_ENVIO",
                motivo: MOTIVO_ERP_RECUSOU_ENVIO_NAO_CONFIRMADO,
              }
            : { status: "RASCUNHO", motivo, chaveEnvio: randomUUID() },
        );
        throw submissionProblem("ERP_RECUSOU", "The ERP rejected the order.", {
          motivo,
        });
      }
      if (submission.createAttempts === 0) {
        await finish(
          beforeCreate(
            isKnownPreCreateFailure(error)
              ? MOTIVO_ERP_NAO_CONFERIDO_ENVIO_NAO_CONFIRMADO
              : MOTIVO_FALHA_INTERNA_ENVIO_NAO_CONFIRMADO,
          ),
        );
        this.throwPreCreateFailure(error, readingPrices);
      }
      if (error instanceof ErpRecusouError && error.erpStatus === 409) {
        this.logger?.warn(
          { pedidoId: id, numero: order.numero, status: error.erpStatus },
          "ERP submission conflict",
        );
      }
      await finish({
        status: "ERRO_DE_ENVIO",
        motivo: shouldRetrySubmission(error)
          ? unconfirmedSendReason(submission.createAttempts)
          : "O ERP não confirmou o envio do pedido.",
      });
      throw submissionProblem(
        "ERRO_DE_ENVIO",
        "The order submission could not be completed.",
      );
    }
  }

  /**
   * The answer to a failure before the ERP create call, after the status is
   * restored: an internal failure goes through as it is (500); an ERP read,
   * credit, or deadline failure answers 503; the create was not called in
   * this request, although after an inconclusive reconciliation the ERP may
   * already have the order from an earlier send.
   */
  private throwPreCreateFailure(error: unknown, readingPrices: boolean): never {
    if (!isKnownPreCreateFailure(error)) throw error;
    if (readingPrices) {
      throw submissionProblem(
        "PRECOS_NAO_CONFERIDOS",
        "The ERP could not be read for the current prices.",
      );
    }
    // Reconciliation, the credit check, or a deadline exhausted before the
    // create call.
    throw submissionProblem(
      "CREDITO_NAO_CONFERIDO",
      "The ERP could not complete the pre-submission checks.",
    );
  }

  /**
   * Steps 1 and 2 of a submission: "sent" for an order already in the ERP,
   * "lock" when the submission may take the lock; otherwise throws the
   * conflict of the status or PEDIDO_SEM_ITENS (confirmed by the PM on
   * 2026-12-05), which leaves the order in its status.
   */
  private resolveSubmissionStatus(order: OrderRecord): "sent" | "lock" {
    if (order.status === "ENVIADO_AO_ERP") return "sent";
    if (SUBMISSION_NOT_ALLOWED_STATUSES.includes(order.status))
      throw submissionConflict(order.status);
    if (isSubmissionStartStatus(order.status) && order.itens.length === 0)
      throw submissionProblem("PEDIDO_SEM_ITENS", "The order has no items.");
    return "lock";
  }

  /**
   * The answer of a submission that lost the order to another request, from the
   * saved status. A status that no 409 of the contract accepts fails as an
   * internal error (harden-order-submission, design decision 3).
   */
  private answerContendedSubmission(order: OrderRecord): Promise<Order> {
    if (order.status === "ENVIADO_AO_ERP") return this.toOrder(order);
    if (
      order.status === "ENVIANDO" ||
      SUBMISSION_NOT_ALLOWED_STATUSES.includes(order.status)
    )
      throw submissionConflict(order.status);
    throw new Error(
      `The submission lock was disputed and the order is saved as ${order.status}.`,
    );
  }

  private async createOrderInErp(
    erp: SubmissionErp,
    order: OrderRecord,
    lease: Date,
    prazoFinal: Date,
    beforeCreate: () => void,
  ): Promise<ErpPedido> {
    const payload = {
      cliente: order.cliente.codigoErp,
      itens: order.itens.map(({ codigoErp, quantidade }) => ({
        produto: codigoErp,
        quantidade,
      })),
      referenciaPortal: order.id,
    };

    for (let attempt = 1; ; attempt += 1) {
      const current = await this.load(order.id);
      if (
        current.status !== "ENVIANDO" ||
        current.atualizadoEm.getTime() !== lease.getTime()
      ) {
        throw submissionConflict(current.status);
      }
      // Checked after the lock is read, so a deadline that passes meanwhile is
      // not counted as an attempt (Bia's review of PR #40, 2026-12-05).
      if (this.now() >= prazoFinal) throw new ErpIndisponivelError();

      try {
        beforeCreate();
        return await erp.criarPedido(payload, order.chaveEnvio, { prazoFinal });
      } catch (error) {
        if (!shouldRetrySubmission(error) || attempt === 3) throw error;
        const delay = erpRetryDelayMs(attempt, error.retryAfterSeconds);
        // A Retry-After of 0 asks for no wait.
        if (delay > 0) {
          if (this.now().getTime() + delay >= prazoFinal.getTime()) throw error;
          await this.wait(delay);
        }
      }
    }
  }

  private submissionErp(): SubmissionErp {
    const { listPedidos, listProdutos, criarPedido } = this.erp;
    if (!listPedidos || !listProdutos || !criarPedido)
      throw new Error("ERP submission is not configured.");
    return {
      listPedidos: listPedidos.bind(this.erp),
      listProdutos: listProdutos.bind(this.erp),
      criarPedido: criarPedido.bind(this.erp),
    };
  }

  private async findOrderInErp(
    erp: SubmissionErp,
    id: string,
    options: ErpReadOptions,
  ): Promise<ErpOrderScan> {
    for (let pagina = 1; pagina <= RECONCILIATION_MAX_PAGES; pagina += 1) {
      const page = await erp.listPedidos(
        { pagina, tamanho: ERP_PAGE_SIZE },
        options,
      );
      const pedido = page.dados.find(
        (candidate) => candidate.referenciaPortal === id,
      );
      if (pedido) return { kind: "found", pedido };
      if (pagina >= page.totalPaginas) return { kind: "absent" };
    }
    return { kind: "inconclusive" };
  }

  private async refreshOrderPrices(
    erp: SubmissionErp,
    order: OrderRecord,
    options: ErpReadOptions,
  ) {
    const remaining = new Set(order.itens.map((item) => item.codigoErp));
    const current = new Map<string, number>();
    for (let pagina = 1; remaining.size > 0; pagina += 1) {
      const page = await erp.listProdutos(
        { pagina, tamanho: ERP_PAGE_SIZE },
        options,
      );
      for (const product of page.dados) {
        // An inactive product stays in `remaining`: it cannot be sold.
        if (product.ativo && remaining.delete(product.codigo))
          current.set(product.codigo, product.precoTabelaCentavos);
      }
      if (pagina >= page.totalPaginas) break;
    }
    if (remaining.size > 0)
      throw new ProdutoIndisponivelError(
        order.itens
          .filter((item) => remaining.has(item.codigoErp))
          .map((item) => ({
            produto: item.codigoErp,
            descricao: item.descricao,
          })),
      );

    const changes = [];
    const lines = [];
    for (const item of order.itens) {
      const price = current.get(item.codigoErp) ?? item.precoUnitarioCentavos;
      lines.push({
        produtoId: item.produtoId,
        quantidade: item.quantidade,
        precoUnitarioCentavos: price,
        subtotalCentavos: price * item.quantidade,
      });
      if (price !== item.precoUnitarioCentavos)
        changes.push({
          produto: item.descricao,
          antesCentavos: item.precoUnitarioCentavos,
          agoraCentavos: price,
        });
    }
    return {
      changes,
      prices: {
        lines,
        totalCentavos: lines.reduce(
          (sum, line) => sum + line.subtotalCentavos,
          0,
        ),
      },
    };
  }

  private async accessible(user: OrderUser, id: string): Promise<OrderRecord> {
    const order = await this.repository.findOrder(id);
    if (
      order === null ||
      !canAccessClient(user, order.cliente.codigoVendedor)
    ) {
      throw new OrderNotFoundError("Order");
    }
    return order;
  }

  private async load(id: string): Promise<OrderRecord> {
    const order = await this.repository.findOrder(id);
    if (order === null) throw new OrderNotFoundError("Order");
    return order;
  }

  /**
   * The credit check before sending (BACK-07, US-006): the client's status,
   * limit, and receivables from the ERP at this moment, never saved, and the
   * unbilled orders from the database. An inactive customer and then an
   * expired contract (S3T15) return before credit is read. A refusal for
   * credit writes the BLOQUEADO_POR_CREDITO block unless `writeCreditBlock`
   * is false.
   */
  async conferirCredito(
    pedidoId: string,
    usuarioId: string,
    options?: ErpReadOptions,
    expectedUpdatedAt?: Date,
    novaChaveEnvio?: string,
    // false: the caller records the refusal itself (BACK-08 after an
    // inconclusive reconciliation keeps the order in ERRO_DE_ENVIO).
    writeCreditBlock = true,
  ): Promise<ConferenciaCredito> {
    const order = await this.load(pedidoId);
    // BACK-08 locks and reconciles the order in ENVIANDO before the check
    // (PM decision of 2026-12-01); any other status is a caller error.
    if (
      order.status !== "ENVIANDO" ||
      (expectedUpdatedAt &&
        order.atualizadoEm.getTime() !== expectedUpdatedAt.getTime())
    )
      throw new PedidoNaoEstaEnviandoError();
    const { codigoErp, id: clienteId } = order.cliente;
    const totalCentavos = order.totalCentavos;

    const erpCliente = await this.readErp(() =>
      options === undefined
        ? this.erp.getCliente(codigoErp)
        : this.erp.getCliente(codigoErp, options),
    );
    if (erpCliente?.status !== "ATIVO") {
      return {
        podeEnviar: false,
        motivo: "CLIENTE_NAO_ATIVO",
        statusClienteErp: erpCliente?.status ?? "NAO_ENCONTRADO_NO_ERP",
        credito: null,
        totalCentavos,
        excedenteCentavos: null,
      };
    }

    // S3T15: the contract comes after the customer status and before any
    // credit read or block, so an expired contract never writes
    // BLOQUEADO_POR_CREDITO (PM review of PR #64).
    const contratoVencidoEm = expiredContractDate(
      await this.repository.findContractTerms(clienteId),
      businessDate(this.now()),
    );
    if (contratoVencidoEm !== null) {
      return {
        podeEnviar: false,
        motivo: "CONTRATO_VENCIDO",
        statusClienteErp: "ATIVO",
        contratoVencidoEm,
        credito: null,
        totalCentavos,
        excedenteCentavos: null,
      };
    }
    const pedidos =
      await this.repository.findUnbilledOrderCandidates(clienteId);
    const savedInvoicedOrderNumbers =
      await this.repository.findInvoicedOrderNumbers(
        listSentErpOrderNumbers(pedidos),
      );
    // Keep reservations when sync writes an invoice during the live read.
    const titulos = await this.readErpReceivables(codigoErp, options);
    const credito = calcularLimiteDisponivel({
      limiteCreditoCentavos: erpCliente.limiteCreditoCentavos,
      titulos: titulos.map(toCreditReceivable),
      pedidosNaoFaturadosCentavos: somarPedidosNaoFaturados({
        pedidos,
        pedidosFaturados: [
          ...savedInvoicedOrderNumbers,
          ...titulos.map(({ pedidoErp }) => String(pedidoErp)),
        ],
        ignorarPedidoId: order.id,
      }),
      hoje: businessDate(this.now()),
    });
    // "Menor ou igual" can be sent (US-006).
    const excedenteCentavos = Math.max(
      0,
      totalCentavos - credito.limiteDisponivelCentavos,
    );
    let lastApproval = -Infinity;
    let lastDraft = -Infinity;
    for (const entry of order.historico) {
      if (entry.para === "APROVADO") {
        lastApproval = Math.max(lastApproval, entry.em.getTime());
      } else if (entry.para === "RASCUNHO") {
        lastDraft = Math.max(lastDraft, entry.em.getTime());
      }
    }
    // TODO(US-008 / FRONT-16): The finance-approval backend must store and enforce the approved total.
    const podeEnviar =
      excedenteCentavos === 0 ||
      (lastApproval !== -Infinity && lastApproval >= lastDraft);
    // The check writes the block itself; BACK-08 only answers 422 (RN-03).
    // The change is conditional, so a sending resumed meanwhile wins.
    if (
      !podeEnviar &&
      writeCreditBlock &&
      !(await this.repository.blockForCredit({
        orderId: order.id,
        expectedUpdatedAt: order.atualizadoEm,
        usuarioId,
        motivo: MOTIVO_BLOQUEIO_POR_CREDITO,
        ...(novaChaveEnvio === undefined ? {} : { novaChaveEnvio }),
      }))
    ) {
      throw new PedidoNaoEstaEnviandoError();
    }
    return {
      podeEnviar,
      motivo: podeEnviar ? null : "CREDITO_INSUFICIENTE",
      statusClienteErp: "ATIVO",
      credito,
      totalCentavos,
      excedenteCentavos,
    };
  }

  /**
   * Runs an ERP read. A 404 refusal means the client left the ERP (null);
   * any other failure means credit was not checked.
   */
  private async readErp<T>(read: () => Promise<T>): Promise<T | null> {
    try {
      return await read();
    } catch (error) {
      if (error instanceof ErpRecusouError && error.erpStatus === 404) {
        return null;
      }
      throw new CreditoNaoConferidoError({ cause: error });
    }
  }

  /** Every page of the client's receivables; any failure stops the check. */
  private async readErpReceivables(
    codigoErp: string,
    options?: ErpReadOptions,
  ): Promise<ErpTitulo[]> {
    const titulos: ErpTitulo[] = [];
    for (let pagina = 1; ; pagina += 1) {
      let page;
      try {
        // Paid ERP receivables also identify invoiced orders.
        const query = { cliente: codigoErp, pagina, tamanho: ERP_PAGE_SIZE };
        page =
          options === undefined
            ? await this.erp.listTitulos(query)
            : await this.erp.listTitulos(query, options);
      } catch (error) {
        throw new CreditoNaoConferidoError({ cause: error });
      }
      titulos.push(...page.dados);
      if (pagina >= page.totalPaginas) return titulos;
    }
  }

  private async toOrder(record: OrderRecord): Promise<Order> {
    const { cliente } = record;
    const [receivables, nome, pedidos, contracts] = await Promise.all([
      this.repository.findUnpaidReceivables(cliente.id),
      this.repository.findSalespersonName(cliente.codigoVendedor),
      this.repository.findUnbilledOrderCandidates(cliente.id),
      this.repository.findContractTerms(cliente.id),
    ]);
    const pedidosFaturados = await this.repository.findInvoicedOrderNumbers(
      listSentErpOrderNumbers(pedidos),
    );
    const today = businessDate(this.now());
    const credito = calcularLimiteDisponivel({
      limiteCreditoCentavos: cliente.limiteCreditoCentavos,
      titulos: receivables,
      pedidosNaoFaturadosCentavos: somarPedidosNaoFaturados({
        pedidos,
        pedidosFaturados,
        ignorarPedidoId:
          record.status === "AGUARDANDO_FINANCEIRO" ? record.id : undefined,
      }),
      hoje: today,
    });

    return {
      id: record.id,
      numero: record.numero,
      status: record.status,
      cliente: {
        id: cliente.id,
        codigoErp: cliente.codigoErp,
        razaoSocial: cliente.razaoSocial,
        status: cliente.status,
        contratoVencidoEm: expiredContractDate(contracts, today),
      },
      vendedor: { codigoVendedor: cliente.codigoVendedor, nome },
      criadoPor: record.criadoPor,
      itens: record.itens,
      totalCentavos: record.totalCentavos,
      numeroErp: record.numeroErp,
      credito,
      // The order's own total only while it is not deducted elsewhere.
      disponivelAposPedidoCentavos: STATUSES_WITH_OWN_TOTAL.includes(
        record.status,
      )
        ? credito.limiteDisponivelCentavos - record.totalCentavos
        : credito.limiteDisponivelCentavos,
      // Newest first, as the order timeline shows it (FRONT-06).
      historico: [...record.historico]
        .sort((a, b) => b.em.getTime() - a.em.getTime())
        .map((entry) => ({ ...entry, em: entry.em.toISOString() })),
      criadoEm: record.criadoEm.toISOString(),
      atualizadoEm: record.atualizadoEm.toISOString(),
    };
  }
}
