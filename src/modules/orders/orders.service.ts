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
import type {
  StatusCliente,
  StatusPedido,
} from "../../shared/database/generated/enums.js";
import type { ErpTitulo } from "../../shared/erp/erp-client.schemas.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import { ErpRecusouError } from "../../shared/erp/erp-client.service.js";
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

export interface OrdersRepository {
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
}

/** What the credit check reads from the ERP (BACK-07). */
export type ErpCreditReader = Pick<ErpClient, "getCliente" | "listTitulos">;

/** The client's status in the ERP, or that the ERP no longer has it. */
export type StatusClienteErp =
  "ATIVO" | "BLOQUEADO" | "INATIVO" | "NAO_ENCONTRADO_NO_ERP";

/** Result of the credit check that BACK-08 runs before sending an order. */
export interface ConferenciaCredito {
  podeEnviar: boolean;
  motivo: null | "CLIENTE_NAO_ATIVO" | "CREDITO_INSUFICIENTE";
  statusClienteErp: StatusClienteErp;
  /** Null when the client is not ATIVO: no credit was computed. */
  credito: CreditPosition | null;
  totalCentavos: number;
  /** Total minus available credit; 0 when it fits, null when not computed. */
  excedenteCentavos: number | null;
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

// A term made only of digits and CNPJ punctuation is also a CNPJ search, as in
// the client search. Terms with letters, such as the code C0001, are not:
// their digits would match almost every CNPJ branch number (0001).
const CNPJ_TERM = /^[\d./\-\s]+$/;
const MINIMUM_CNPJ_DIGITS = 3;

function cnpjDigits(term: string): string | undefined {
  if (!CNPJ_TERM.test(term)) {
    return undefined;
  }
  const digits = term.replace(/\D/g, "");
  return digits.length >= MINIMUM_CNPJ_DIGITS ? digits : undefined;
}

export class PedidoNaoEstaEnviandoError extends Error {
  constructor() {
    super("The credit check runs only on an order in ENVIANDO.");
    this.name = "PedidoNaoEstaEnviandoError";
  }
}

/** Reason of the block by credit in the status history (RN-03). */
export const MOTIVO_BLOQUEIO_POR_CREDITO = "Total acima do limite disponível";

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

export class OrdersService {
  constructor(
    private readonly repository: OrdersRepository,
    private readonly now: () => Date,
    private readonly erp: ErpCreditReader,
  ) {}

  /**
   * Checks, in order: client in the portfolio (404), client ATIVO (422),
   * then reuses the user's RASCUNHO for the client or creates one.
   */
  async openDraft(
    user: OrderUser,
    clienteId: string,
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
    if (own.codigoVendedor !== undefined && vendedor !== "") {
      throw new OrderListForbiddenError();
    }
    const filter: PortfolioFilter =
      vendedor === "" ? own : { codigoVendedor: vendedor };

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
      criteria.digitosCnpj = cnpjDigits(term);
    }

    const { orders, total } = await this.repository.listOrders(criteria);
    const names = await this.repository.findSalespersonNames([
      ...new Set(orders.map(({ cliente }) => cliente.codigoVendedor)),
    ]);
    return {
      itens: orders.map(({ cliente, criadoEm, ...order }) => ({
        id: order.id,
        numero: order.numero,
        cliente: {
          id: cliente.id,
          codigoErp: cliente.codigoErp,
          razaoSocial: cliente.razaoSocial,
        },
        vendedor: {
          codigoVendedor: cliente.codigoVendedor,
          nome: names.get(cliente.codigoVendedor) ?? null,
        },
        criadoEm: criadoEm.toISOString(),
        status: order.status,
        numeroErp: order.numeroErp,
        totalCentavos: order.totalCentavos,
        criadoPor: order.criadoPor,
      })),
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

  /** The order, if it exists and its client is in the user's portfolio. */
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
   * unbilled orders from the database. It does not change the order.
   */
  async conferirCredito(
    pedidoId: string,
    usuarioId: string,
  ): Promise<ConferenciaCredito> {
    const order = await this.load(pedidoId);
    // BACK-08 locks and reconciles the order in ENVIANDO before the check
    // (PM decision of 2026-12-01); any other status is a caller error.
    if (order.status !== "ENVIANDO") throw new PedidoNaoEstaEnviandoError();
    const { codigoErp, id: clienteId } = order.cliente;
    const totalCentavos = order.totalCentavos;

    const erpCliente = await this.readErp(() => this.erp.getCliente(codigoErp));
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

    const pedidos =
      await this.repository.findUnbilledOrderCandidates(clienteId);
    const savedInvoicedOrderNumbers =
      await this.repository.findInvoicedOrderNumbers(
        listSentErpOrderNumbers(pedidos),
      );
    // Keep reservations when sync writes an invoice during the live read.
    const titulos = await this.readErpReceivables(codigoErp);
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
      !(await this.repository.blockForCredit({
        orderId: order.id,
        expectedUpdatedAt: order.atualizadoEm,
        usuarioId,
        motivo: MOTIVO_BLOQUEIO_POR_CREDITO,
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
  private async readErpReceivables(codigoErp: string): Promise<ErpTitulo[]> {
    const titulos: ErpTitulo[] = [];
    for (let pagina = 1; ; pagina += 1) {
      let page;
      try {
        // Paid ERP receivables also identify invoiced orders.
        page = await this.erp.listTitulos({
          cliente: codigoErp,
          pagina,
          tamanho: ERP_PAGE_SIZE,
        });
      } catch (error) {
        throw new CreditoNaoConferidoError({ cause: error });
      }
      titulos.push(...page.dados);
      if (pagina >= page.totalPaginas) return titulos;
    }
  }

  private async toOrder(record: OrderRecord): Promise<Order> {
    const { cliente } = record;
    const [receivables, nome, pedidos] = await Promise.all([
      this.repository.findUnpaidReceivables(cliente.id),
      this.repository.findSalespersonName(cliente.codigoVendedor),
      this.repository.findUnbilledOrderCandidates(cliente.id),
    ]);
    const pedidosFaturados = await this.repository.findInvoicedOrderNumbers(
      listSentErpOrderNumbers(pedidos),
    );
    const credito = calcularLimiteDisponivel({
      limiteCreditoCentavos: cliente.limiteCreditoCentavos,
      titulos: receivables,
      pedidosNaoFaturadosCentavos: somarPedidosNaoFaturados({
        pedidos,
        pedidosFaturados,
        ignorarPedidoId:
          record.status === "AGUARDANDO_FINANCEIRO" ? record.id : undefined,
      }),
      hoje: businessDate(this.now()),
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
