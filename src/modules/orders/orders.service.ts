import type { CreditReceivable } from "../../shared/credit/available-credit.js";
import type {
  StatusCliente,
  StatusPedido,
} from "../../shared/database/generated/enums.js";
import type {
  ClientPortfolioFilter,
  PortfolioUser,
} from "../../shared/http/require-role.js";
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
  nextStatus(current: StatusPedido): StatusPedido | null;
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

export class OrdersService {
  constructor(
    private readonly repository: OrdersRepository,
    private readonly now: () => Date,
  ) {}

  openDraft(
    _user: OrderUser,
    _clienteId: string,
  ): Promise<{ order: Order; created: boolean }> {
    return Promise.reject(new Error("Not implemented"));
  }

  getOrder(_user: OrderUser, _id: string): Promise<Order> {
    return Promise.reject(new Error("Not implemented"));
  }

  setItems(_user: OrderUser, _id: string, _body: SetItemsBody): Promise<Order> {
    return Promise.reject(new Error("Not implemented"));
  }
}
