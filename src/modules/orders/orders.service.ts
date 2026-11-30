import type { CreditReceivable } from "../../shared/credit/available-credit.js";
import { calcularLimiteDisponivel } from "../../shared/credit/available-credit.js";
import { businessDate } from "../../shared/credit/business-date.js";
import type {
  StatusCliente,
  StatusPedido,
} from "../../shared/database/generated/enums.js";
import {
  canAccessClient,
  clientPortfolioFilter,
} from "../../shared/http/require-role.js";
import type {
  ClientPortfolioFilter,
  PortfolioUser,
} from "../../shared/http/require-role.js";
import { ORDER_MAX_LINES, ORDER_MAX_QUANTITY } from "./orders.schemas.js";
import type {
  Order,
  OrderProblemCode,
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
}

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

  private async toOrder(record: OrderRecord): Promise<Order> {
    const { cliente } = record;
    const [receivables, nome] = await Promise.all([
      this.repository.findUnpaidReceivables(cliente.id),
      this.repository.findSalespersonName(cliente.codigoVendedor),
    ]);
    const credito = calcularLimiteDisponivel({
      limiteCreditoCentavos: cliente.limiteCreditoCentavos,
      titulos: receivables,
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
      disponivelAposPedidoCentavos:
        credito.limiteDisponivelCentavos - record.totalCentavos,
      // Newest first, as the order timeline shows it (FRONT-06).
      historico: [...record.historico]
        .sort((a, b) => b.em.getTime() - a.em.getTime())
        .map((entry) => ({ ...entry, em: entry.em.toISOString() })),
      criadoEm: record.criadoEm.toISOString(),
      atualizadoEm: record.atualizadoEm.toISOString(),
    };
  }
}
