import {
  expiredContractDate,
  type ContractTermReader,
} from "../../shared/contracts/expired-contract.js";
import {
  calcularLimiteDisponivel,
  listOverdueReceivables,
  listSentErpOrderNumbers,
  somarPedidosNaoFaturados,
} from "../../shared/credit/available-credit.js";
import { businessDate } from "../../shared/credit/business-date.js";
import { cnpjSearchDigits } from "../../shared/database/cnpj-search-digits.js";
import type {
  ClientReceivable,
  ClientUnbilledOrder,
} from "../../shared/credit/unpaid-receivables.js";
import type {
  FaixaRisco,
  StatusCliente,
} from "../../shared/database/generated/enums.js";
import type { ClientPortfolioFilter } from "../../shared/http/require-role.js";
import { CUSTOMER_PAGE_SIZE } from "./customers.schemas.js";
import type {
  CustomerPage,
  CustomerProfile,
  CustomerSearchQuery,
} from "./customers.schemas.js";

/** Portfolio of a user who may see clients: `{}` means every portfolio. */
export type PortfolioFilter = NonNullable<ClientPortfolioFilter>;

export interface CustomerRecord {
  id: string;
  codigoErp: string;
  razaoSocial: string;
  cnpj: string;
  cidade: string;
  uf: string;
  segmento: string;
  status: StatusCliente;
  codigoVendedor: string;
  limiteCreditoCentavos: number;
}

/** An unpaid ERP receivable of a client, as the shared query returns it. */
export type ReceivableRecord = ClientReceivable;

/** A client's order that may still use credit (BACK-07). */
export type UnbilledOrderRecord = ClientUnbilledOrder;

export interface CustomerSearchCriteria {
  filter: PortfolioFilter;
  skip: number;
  take: number;
  /** Matched against part of the company name and of the ERP code. */
  texto?: string | undefined;
  /** Matched against part of the CNPJ, which is stored as digits only. */
  digitosCnpj?: string | undefined;
}

/** The client's most recent churn-risk calculation, any band. */
export interface CustomerRiskRecord {
  faixa: FaixaRisco;
  motivoPrincipal: string;
  calculadoEm: Date;
}

/** End of the last run of each type that read every page (SUCESSO or PARCIAL). */
export interface LastCompleteSyncs {
  clientesEm: Date | null;
  titulosEm: Date | null;
}

export interface CustomersRepository extends ContractTermReader {
  search(
    criteria: CustomerSearchCriteria,
  ): Promise<{ customers: CustomerRecord[]; total: number }>;
  findById(id: string, filter: PortfolioFilter): Promise<CustomerRecord | null>;
  /** ERP receivables that are not paid, of the given clients. */
  findUnpaidReceivables(customerIds: string[]): Promise<ReceivableRecord[]>;
  /** Orders that may reserve credit for the given clients. */
  findUnbilledOrderCandidates(
    customerIds: string[],
  ): Promise<UnbilledOrderRecord[]>;
  /** Order numbers found in saved ERP receivables. */
  findInvoicedOrderNumbers(numerosErp: string[]): Promise<string[]>;
  findSalespersonNames(codes: string[]): Promise<Map<string, string>>;
  findLastCompleteSyncs(): Promise<LastCompleteSyncs>;
  /** Latest issue date of the client's receivables, of any origin. */
  findLastReceivableIssueDate(customerId: string): Promise<Date | null>;
  findLatestRisk(customerId: string): Promise<CustomerRiskRecord | null>;
}

function groupByCustomer<T extends { clienteId: string }>(
  rows: T[],
): Map<string, T[]> {
  const byCustomer = new Map<string, T[]>();
  for (const row of rows) {
    const group = byCustomer.get(row.clienteId) ?? [];
    group.push(row);
    byCustomer.set(row.clienteId, group);
  }
  return byCustomer;
}

/** The credit data of a page of clients, loaded with one query per kind. */
interface CreditData {
  receivables: ReceivableRecord[];
  unbilledOrders: UnbilledOrderRecord[];
  invoicedOrderNumbers: string[];
}

export class CustomersService {
  constructor(
    private readonly repository: CustomersRepository,
    private readonly now: () => Date,
  ) {}

  async search(
    filter: PortfolioFilter,
    query: CustomerSearchQuery,
  ): Promise<CustomerPage> {
    const criteria: CustomerSearchCriteria = {
      filter,
      skip: (query.pagina - 1) * CUSTOMER_PAGE_SIZE,
      take: CUSTOMER_PAGE_SIZE,
    };
    const term = query.busca?.trim() ?? "";
    if (term !== "") {
      criteria.texto = term;
      criteria.digitosCnpj = cnpjSearchDigits(term);
    }

    const { customers, total } = await this.repository.search(criteria);
    const page = {
      total,
      pagina: query.pagina,
      tamanhoPagina: CUSTOMER_PAGE_SIZE,
    };
    if (customers.length === 0) {
      return { itens: [], ...page };
    }

    const [credit, salespersonNames] = await Promise.all([
      this.loadCreditData(customers.map(({ id }) => id)),
      this.repository.findSalespersonNames([
        ...new Set(customers.map(({ codigoVendedor }) => codigoVendedor)),
      ]),
    ]);
    const receivablesByCustomer = groupByCustomer(credit.receivables);
    const ordersByCustomer = groupByCustomer(credit.unbilledOrders);
    const hoje = businessDate(this.now());

    return {
      itens: customers.map(
        ({ segmento: _segmento, limiteCreditoCentavos, ...listed }) => ({
          ...listed,
          vendedorNome: salespersonNames.get(listed.codigoVendedor) ?? null,
          limiteDisponivelCentavos: calcularLimiteDisponivel({
            limiteCreditoCentavos,
            titulos: receivablesByCustomer.get(listed.id) ?? [],
            pedidosNaoFaturadosCentavos: somarPedidosNaoFaturados({
              pedidos: ordersByCustomer.get(listed.id) ?? [],
              pedidosFaturados: credit.invoicedOrderNumbers,
            }),
            hoje,
          }).limiteDisponivelCentavos,
        }),
      ),
      ...page,
    };
  }

  /** Returns null for a missing client and for a client outside the portfolio. */
  async getProfile(
    filter: PortfolioFilter,
    id: string,
  ): Promise<CustomerProfile | null> {
    // The sync times do not depend on the client, so they load alongside it.
    const [customer, syncs] = await Promise.all([
      this.repository.findById(id, filter),
      this.repository.findLastCompleteSyncs(),
    ]);
    if (customer === null) {
      return null;
    }

    const [
      { receivables, unbilledOrders, invoicedOrderNumbers },
      salespersonNames,
      lastIssueDate,
      latestRisk,
      contracts,
    ] = await Promise.all([
      this.loadCreditData([customer.id]),
      this.repository.findSalespersonNames([customer.codigoVendedor]),
      this.repository.findLastReceivableIssueDate(customer.id),
      this.repository.findLatestRisk(customer.id),
      this.repository.findContractTerms(customer.id),
    ]);
    const hoje = businessDate(this.now());
    const { limiteCreditoCentavos, ...registration } = customer;

    return {
      ...registration,
      contratoVencidoEm: expiredContractDate(contracts, hoje),
      vendedorNome: salespersonNames.get(customer.codigoVendedor) ?? null,
      credito: calcularLimiteDisponivel({
        limiteCreditoCentavos,
        titulos: receivables,
        pedidosNaoFaturadosCentavos: somarPedidosNaoFaturados({
          pedidos: unbilledOrders,
          pedidosFaturados: invoicedOrderNumbers,
        }),
        hoje,
      }),
      titulosVencidos: listOverdueReceivables(receivables, hoje),
      // RN-17: the cutoff between spreadsheet and ERP is applied when the
      // receivables are written, so the latest of either origin counts.
      ultimoPedidoEm: lastIssueDate?.toISOString() ?? null,
      // RN-20: the newest calculation of this client, even outside the latest
      // global calculation or in the BAIXO band.
      risco:
        latestRisk === null
          ? null
          : {
              ...latestRisk,
              calculadoEm: latestRisk.calculadoEm.toISOString(),
            },
      ultimaSincronizacao: {
        clientesEm: syncs.clientesEm?.toISOString() ?? null,
        titulosEm: syncs.titulosEm?.toISOString() ?? null,
      },
    };
  }

  private async loadCreditData(customerIds: string[]): Promise<CreditData> {
    const [receivables, unbilledOrders] = await Promise.all([
      this.repository.findUnpaidReceivables(customerIds),
      this.repository.findUnbilledOrderCandidates(customerIds),
    ]);
    const invoicedOrderNumbers = await this.repository.findInvoicedOrderNumbers(
      listSentErpOrderNumbers(unbilledOrders),
    );
    return { receivables, unbilledOrders, invoicedOrderNumbers };
  }
}
