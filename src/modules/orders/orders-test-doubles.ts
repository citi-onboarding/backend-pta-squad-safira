import type {
  CreditReceivable,
  UnbilledOrderCandidate,
} from "../../shared/credit/available-credit.js";
import { unbilledOrderStatuses } from "../../shared/credit/available-credit.js";
import type { StatusPedido } from "../../shared/database/generated/enums.js";
import type {
  BlockForCreditInput,
  OrderClientRecord,
  OrderListCriteria,
  OrderListRecord,
  OrderProductRecord,
  OrderRecord,
  OrdersRepository,
  OrderUser,
  PortfolioFilter,
  ReplaceItemsInput,
} from "./orders.service.js";

import { isSubmissionStartStatus } from "./orders.service.js";
import type {
  FinishSubmissionInput,
  LockSubmissionInput,
} from "./orders.service.js";

// In-memory repository for the orders service: the database is an external
// dependency. The service itself is real.

export const patricia: OrderUser = {
  id: "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b01",
  papel: "VENDEDOR",
  codigosVendedor: ["Patrícia Lins"],
};
export const juliana: OrderUser = {
  id: "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b02",
  papel: "VENDEDOR",
  codigosVendedor: ["Juliana Freitas"],
};
export const gerente: OrderUser = {
  id: "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b03",
  papel: "GERENTE",
  codigosVendedor: [],
};
export const financeiro: OrderUser = {
  id: "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b04",
  papel: "FINANCEIRO",
  codigosVendedor: [],
};

export const userNames = new Map([
  [patricia.id, "Patrícia"],
  [juliana.id, "Juliana Freitas"],
  [gerente.id, "Renata"],
  [financeiro.id, "Sérgio"],
]);

function client(
  index: number,
  overrides: Partial<OrderClientRecord>,
): OrderClientRecord {
  return {
    id: `6a1f3c2e-8b7d-4e5f-9a0b-1c2d3e4f${String(index).padStart(4, "0")}`,
    codigoErp: `C${String(9000 + index)}`,
    razaoSocial: `Cliente ${String(index)}`,
    status: "ATIVO",
    codigoVendedor: "Patrícia Lins",
    limiteCreditoCentavos: 2_000_000,
    ...overrides,
  };
}

export const c9001 = client(1, { razaoSocial: "Construtora Exemplo Ltda" });
export const c9002 = client(2, { status: "BLOQUEADO" });
export const c9003 = client(3, { status: "INATIVO" });
export const c9101 = client(101, { codigoVendedor: "Juliana Freitas" });
export const semVendedor = client(102, { codigoVendedor: "Vendedor Antigo" });

export function product(
  index: number,
  overrides: Partial<OrderProductRecord> = {},
): OrderProductRecord {
  return {
    id: `7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a${String(index).padStart(4, "0")}`,
    codigoErp: `P${String(9000 + index)}`,
    descricao: `Produto ${String(index)}`,
    unidade: "un",
    precoTabelaCentavos: 1_000,
    ativo: true,
    ...overrides,
  };
}

export const p9001 = product(1, {
  descricao: "Cabo flexível 2,5 mm² 100 m",
  unidade: "rolo",
  precoTabelaCentavos: 28_990,
});
export const p9002 = product(2, { precoTabelaCentavos: 4_750 });
export const inativo = product(99, { ativo: false });
/** 60 more active products, for the line limit. */
export const manyProducts = Array.from({ length: 60 }, (_, index) =>
  product(100 + index),
);

type StoredOrder = Omit<OrderRecord, "cliente"> & { clienteId: string };

export class InMemoryOrdersRepository implements OrdersRepository {
  readonly clients = new Map(
    [c9001, c9002, c9003, c9101, semVendedor].map((row) => [row.id, row]),
  );
  readonly products = new Map(
    [p9001, p9002, inativo, ...manyProducts].map((row) => [row.id, row]),
  );
  readonly contracts = new Map<string, { inicio: string; fim: string }[]>();
  findContractTerms(customerId: string) {
    return Promise.resolve(this.contracts.get(customerId) ?? []);
  }
  readonly orders = new Map<string, StoredOrder>();
  readonly receivables = new Map<string, CreditReceivable[]>();
  readonly salespersonNames = new Map([
    ["Patrícia Lins", "Patrícia"],
    ["Juliana Freitas", "Juliana Freitas"],
  ]);
  /** CNPJ of each client, digits only, as the database stores it. */
  readonly cnpjs = new Map([
    [c9001.id, "11222333000181"],
    [c9002.id, "22333444000155"],
    [c9003.id, "33444555000166"],
    [c9101.id, "44555666000177"],
    [semVendedor.id, "55666777000188"],
  ]);
  /** Runs between the service's read and the locked write of the items. */
  beforeReplace: (() => void) | undefined;

  private nextNumber = 1;
  private clock = Date.parse("2026-11-30T12:00:00.000Z");

  private tick(): Date {
    this.clock += 1_000;
    return new Date(this.clock);
  }

  private userRef(id: string) {
    return { id, nome: userNames.get(id) ?? "?" };
  }

  findClient(
    id: string,
    filter: PortfolioFilter,
  ): Promise<OrderClientRecord | null> {
    const row = this.clients.get(id);
    const inPortfolio =
      row !== undefined &&
      (filter.codigosVendedor === undefined ||
        filter.codigosVendedor.includes(row.codigoVendedor));
    return Promise.resolve(inPortfolio ? { ...row } : null);
  }

  findOrCreateDraft(
    clienteId: string,
    usuarioId: string,
  ): Promise<{ id: string; created: boolean }> {
    const draft = [...this.orders.values()].find(
      (order) =>
        order.clienteId === clienteId &&
        order.criadoPor.id === usuarioId &&
        (order.status === "RASCUNHO" ||
          order.status === "BLOQUEADO_POR_CREDITO"),
    );
    if (draft !== undefined) {
      return Promise.resolve({ id: draft.id, created: false });
    }
    const id = this.addOrder(clienteId, usuarioId, "RASCUNHO");
    return Promise.resolve({ id, created: true });
  }

  createDocumentDraft(): Promise<string> {
    return Promise.reject(
      new Error("Document drafts require the PostgreSQL test repository."),
    );
  }

  /** Stores an order as if it had been opened and then reached `status`. */
  addOrder(clienteId: string, usuarioId: string, status: StatusPedido): string {
    const number = this.nextNumber++;
    const id = `5c3d2e1f-0a9b-4c8d-8e7f-6a5b4c3d${String(number).padStart(4, "0")}`;
    const opened = this.tick();
    const historico: StoredOrder["historico"] = [
      {
        de: null,
        para: "RASCUNHO",
        usuario: this.userRef(usuarioId),
        motivo: null,
        em: opened,
      },
    ];
    if (status !== "RASCUNHO") {
      historico.push({
        de: "RASCUNHO",
        para: status,
        usuario: this.userRef(usuarioId),
        motivo: null,
        em: this.tick(),
      });
    }
    this.orders.set(id, {
      id,
      numero: number,
      status,
      totalCentavos: 0,
      numeroErp: null,
      chaveEnvio: id,
      criadoEm: opened,
      atualizadoEm: opened,
      clienteId,
      criadoPor: this.userRef(usuarioId),
      itens: [],
      historico,
    });
    return id;
  }

  setCreatedAt(id: string, criadoEm: Date): void {
    const order = this.orders.get(id);
    if (order !== undefined) order.criadoEm = criadoEm;
  }

  setStatus(id: string, status: StatusPedido): void {
    const order = this.orders.get(id);
    if (order !== undefined) order.status = status;
  }

  findOrder(id: string): Promise<OrderRecord | null> {
    const order = this.orders.get(id);
    const cliente =
      order === undefined ? undefined : this.clients.get(order.clienteId);
    if (order === undefined || cliente === undefined) {
      return Promise.resolve(null);
    }
    // Stored oldest first: the service decides the order of the history.
    return Promise.resolve({
      ...structuredClone(order),
      cliente: { ...cliente },
    });
  }

  findProducts(ids: string[]): Promise<OrderProductRecord[]> {
    return Promise.resolve(
      ids.flatMap((id) => {
        const row = this.products.get(id);
        return row === undefined ? [] : [{ ...row }];
      }),
    );
  }

  replaceItems(input: ReplaceItemsInput): Promise<"replaced" | "not-editable"> {
    this.beforeReplace?.();
    const order = this.orders.get(input.orderId);
    if (order === undefined) return Promise.resolve("not-editable");
    const next = input.nextStatus(order.status);
    if (next === null) return Promise.resolve("not-editable");

    order.itens = input.lines.map((line) => {
      const row = this.products.get(line.produtoId);
      if (row === undefined) throw new Error("Unknown product in a line.");
      return {
        ...line,
        codigoErp: row.codigoErp,
        descricao: row.descricao,
        unidade: row.unidade,
      };
    });
    order.totalCentavos = input.totalCentavos;
    order.atualizadoEm = this.tick();
    if (next !== order.status) {
      order.historico.push({
        de: order.status,
        para: next,
        usuario: this.userRef(input.usuarioId),
        motivo: null,
        em: order.atualizadoEm,
      });
      order.status = next;
    }
    return Promise.resolve("replaced");
  }

  lockSubmission({
    order,
    usuarioId,
    now,
    staleBefore,
  }: LockSubmissionInput): Promise<boolean> {
    const current = this.orders.get(order.id);
    if (current?.atualizadoEm.getTime() !== order.atualizadoEm.getTime())
      return Promise.resolve(false);
    const stale =
      current.status === "ENVIANDO" && current.atualizadoEm < staleBefore;
    if (!stale && !isSubmissionStartStatus(current.status))
      return Promise.resolve(false);
    current.historico.push({
      de: current.status,
      para: "ENVIANDO",
      usuario: this.userRef(usuarioId),
      motivo: null,
      em: now,
    });
    current.status = "ENVIANDO";
    current.atualizadoEm = now;
    return Promise.resolve(true);
  }

  finishSubmission(input: FinishSubmissionInput): Promise<boolean> {
    const order = this.orders.get(input.orderId);
    if (
      order?.status !== "ENVIANDO" ||
      order.atualizadoEm.getTime() !== input.expectedUpdatedAt.getTime()
    )
      return Promise.resolve(false);
    order.status = input.status;
    if (input.numeroErp !== undefined) order.numeroErp = input.numeroErp;
    if (input.chaveEnvio !== undefined) order.chaveEnvio = input.chaveEnvio;
    if (input.prices !== undefined) {
      const { lines, totalCentavos } = input.prices;
      order.totalCentavos = totalCentavos;
      order.itens = order.itens.map((item) => ({
        ...item,
        ...lines.find((line) => line.produtoId === item.produtoId),
      }));
    }
    order.historico.push({
      de: "ENVIANDO",
      para: input.status,
      usuario: this.userRef(input.usuarioId),
      motivo: input.motivo ?? null,
      em: new Date(order.atualizadoEm.getTime() + 1),
    });
    order.atualizadoEm = new Date(order.atualizadoEm.getTime() + 1);
    return Promise.resolve(true);
  }

  findUnpaidReceivables(clienteId: string): Promise<CreditReceivable[]> {
    return Promise.resolve(this.receivables.get(clienteId) ?? []);
  }

  findSalespersonName(codigoVendedor: string): Promise<string | null> {
    return Promise.resolve(this.salespersonNames.get(codigoVendedor) ?? null);
  }

  // BACK-07: the client's orders that may still use credit, and the ERP order
  // numbers its receivables mention, as the shared queries return them.
  readonly invoicedOrderNumbers = new Map<string, string[]>();

  findUnbilledOrderCandidates(
    clienteId: string,
  ): Promise<UnbilledOrderCandidate[]> {
    return Promise.resolve(
      [...this.orders.values()]
        .filter(
          (order) =>
            order.clienteId === clienteId &&
            unbilledOrderStatuses.includes(order.status),
        )
        .map(({ id, status, numeroErp, totalCentavos }) => ({
          id,
          status,
          numeroErp,
          totalCentavos,
        })),
    );
  }

  findInvoicedOrderNumbers(numerosErp: string[]): Promise<string[]> {
    return Promise.resolve(
      Array.from(this.invoicedOrderNumbers.values())
        .flat()
        .filter((numeroErp) => numerosErp.includes(numeroErp)),
    );
  }

  /** ENVIANDO → BLOQUEADO_POR_CREDITO only while the order is ENVIANDO. */
  blockForCredit(input: BlockForCreditInput): Promise<boolean> {
    const order = this.orders.get(input.orderId);
    if (
      order?.status !== "ENVIANDO" ||
      order.atualizadoEm.getTime() !== input.expectedUpdatedAt.getTime()
    ) {
      return Promise.resolve(false);
    }
    order.status = "BLOQUEADO_POR_CREDITO";
    if (input.novaChaveEnvio !== undefined)
      order.chaveEnvio = input.novaChaveEnvio;
    order.atualizadoEm = this.tick();
    order.historico.push({
      de: "ENVIANDO",
      para: "BLOQUEADO_POR_CREDITO",
      usuario: this.userRef(input.usuarioId),
      motivo: input.motivo,
      em: order.atualizadoEm,
    });
    return Promise.resolve(true);
  }

  // BACK-10: the same filters, order, and page as the database query.
  listOrders(
    criteria: OrderListCriteria,
  ): Promise<{ orders: OrderListRecord[]; total: number }> {
    const contains = (value: string, term: string) =>
      value.toLowerCase().includes(term.toLowerCase());
    const matching = [...this.orders.values()]
      .flatMap((order) => {
        const cliente = this.clients.get(order.clienteId);
        return cliente === undefined ? [] : [{ order, cliente }];
      })
      .filter(({ order, cliente }) => {
        const { filter, clienteId, status, texto, digitosCnpj } = criteria;
        if (
          filter.codigosVendedor !== undefined &&
          !filter.codigosVendedor.includes(cliente.codigoVendedor)
        ) {
          return false;
        }
        if (clienteId !== undefined && clienteId !== cliente.id) return false;
        if (status !== undefined && status !== order.status) return false;
        if (texto === undefined) return true;
        return (
          contains(cliente.razaoSocial, texto) ||
          contains(cliente.codigoErp, texto) ||
          (digitosCnpj !== undefined &&
            (this.cnpjs.get(cliente.id) ?? "").includes(digitosCnpj))
        );
      })
      .sort(
        (a, b) =>
          b.order.criadoEm.getTime() - a.order.criadoEm.getTime() ||
          a.order.id.localeCompare(b.order.id),
      );
    return Promise.resolve({
      total: matching.length,
      orders: matching
        .slice(criteria.skip, criteria.skip + criteria.take)
        .map(({ order, cliente }) => ({
          id: order.id,
          numero: order.numero,
          status: order.status,
          totalCentavos: order.totalCentavos,
          numeroErp: order.numeroErp,
          criadoEm: order.criadoEm,
          cliente: {
            id: cliente.id,
            codigoErp: cliente.codigoErp,
            razaoSocial: cliente.razaoSocial,
            codigoVendedor: cliente.codigoVendedor,
          },
          criadoPor: { ...order.criadoPor },
        })),
    });
  }

  findSalespersonNames(codes: string[]): Promise<Map<string, string>> {
    return Promise.resolve(
      new Map(
        codes.flatMap((code) => {
          const nome = this.salespersonNames.get(code);
          return nome === undefined ? [] : [[code, nome] as const];
        }),
      ),
    );
  }

  listSalespersonCodesWithOrders(): Promise<string[]> {
    const codes = new Set(
      [...this.orders.values()].flatMap((order) => {
        const cliente = this.clients.get(order.clienteId);
        return cliente === undefined ? [] : [cliente.codigoVendedor];
      }),
    );
    return Promise.resolve([...codes].sort());
  }
}
