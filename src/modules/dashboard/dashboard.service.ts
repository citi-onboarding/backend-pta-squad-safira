import {
  businessDate,
  daysBetween,
} from "../../shared/credit/business-date.js";
import type {
  OverdueClient,
  OverdueClientList,
  OverdueClientsQuery,
  SalespersonSales,
  StateSales,
  WeeklySummary,
  WeekQuery,
} from "./dashboard.schemas.js";

/** A Monday-to-Sunday week, both days as YYYY-MM-DD. */
export interface WeekRange {
  inicio: string;
  fim: string;
}

export interface WeekAndPrevious {
  semana: WeekRange;
  semanaAnterior: WeekRange;
}

/**
 * Sales of a week for one salesperson and state of the client, summed in the
 * database in one statement, so the rows always add up to the week.
 */
export interface PlacementSalesRecord {
  codigoVendedor: string;
  uf: string;
  vendasCentavos: number;
}

/** A week's sales by salesperson and state, and the previous week's total. */
export interface WeekSalesRecord {
  placements: PlacementSalesRecord[];
  previousCentavos: number;
}

/** Clients with overdue ERP receivables and their sum, counted in the database. */
export interface OverdueSummaryRecord {
  quantidade: number;
  vencidoCentavos: number;
}

/** Overdue ERP receivables of one client, summed in the database. */
export interface OverdueGroupRecord {
  clienteId: string;
  vencidoCentavos: number;
  /** Oldest overdue due date, YYYY-MM-DD. */
  vencimentoMaisAntigo: string;
}

export interface OverdueClientRecord {
  id: string;
  codigoErp: string;
  razaoSocial: string;
  codigoVendedor: string;
}

/** Clients by their latest churn-risk calculation. */
export interface RiskCountsRecord {
  alto: number;
  medio: number;
  calculadoEm: Date | null;
}

export interface DashboardRepository {
  /**
   * Orders placed, each once: the week's by the client's salesperson and
   * state, and the previous week's total, read in one snapshot.
   */
  salesByPlacement(
    week: WeekRange,
    previous: WeekRange,
  ): Promise<WeekSalesRecord>;
  /** Names of active portal users with the VENDEDOR role, by their code. */
  findSalespersonNames(codes: string[]): Promise<Map<string, string>>;
  /** Unpaid ERP receivables due before `hoje`, grouped by client. */
  overdueByClient(
    hoje: string,
    codigoVendedor?: string,
  ): Promise<OverdueGroupRecord[]>;
  /** Number of clients with overdue ERP receivables and their sum. */
  overdueSummary(hoje: string): Promise<OverdueSummaryRecord>;
  findOverdueClients(ids: string[]): Promise<OverdueClientRecord[]>;
  latestRiskCounts(): Promise<RiskCountsRecord>;
  /** End of the last receivables sync that ended SUCESSO or PARCIAL. */
  lastCompleteReceivablesSync(): Promise<Date | null>;
}

const MILLISECONDS_PER_DAY = 86_400_000;

function addDays(isoDate: string, days: number): string {
  return new Date(
    Date.parse(`${isoDate}T00:00:00Z`) + days * MILLISECONDS_PER_DAY,
  )
    .toISOString()
    .slice(0, 10);
}

/** The Monday-to-Sunday week that contains a calendar date, and the week before. */
export function weekContaining(date: string): WeekAndPrevious {
  // getUTCDay: 0 is Sunday. Days since Monday: Monday 0, ..., Sunday 6.
  const daysSinceMonday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(date, -daysSinceMonday);
  return {
    semana: { inicio: monday, fim: addDays(monday, 6) },
    semanaAnterior: { inicio: addDays(monday, -7), fim: addDays(monday, -1) },
  };
}

/**
 * (week − previous) ÷ previous × 100, rounded to one decimal place half away
 * from zero; null when the previous week's sales are zero or negative
 * (a credit note can make them negative, and dividing by them inverts the sign).
 */
export function variacaoPercentual(
  vendasCentavos: number,
  anteriorCentavos: number,
): number | null {
  if (anteriorCentavos <= 0) {
    return null;
  }
  const difference = vendasCentavos - anteriorCentavos;
  // Tenths of a percent, computed from integers so that an exact half is
  // not lost to floating point; rounding the absolute value rounds away
  // from zero.
  const tenths = Math.round((Math.abs(difference) * 1000) / anteriorCentavos);
  return tenths === 0 ? 0 : (Math.sign(difference) * tenths) / 10;
}

function addTo(totals: Map<string, number>, key: string, cents: number): void {
  totals.set(key, (totals.get(key) ?? 0) + cents);
}

function compareText(first: string, second: string): number {
  return first.localeCompare(second, "pt-BR");
}

// Largest sales first, then by key, so the order never changes.
function bySales(totals: Map<string, number>): [string, number][] {
  return [...totals].sort(
    ([firstKey, first], [secondKey, second]) =>
      second - first || compareText(firstKey, secondKey),
  );
}

export class DashboardService {
  constructor(
    private readonly repository: DashboardRepository,
    private readonly now: () => Date,
  ) {}

  async weeklySummary(query: WeekQuery): Promise<WeeklySummary> {
    const hoje = businessDate(this.now());
    const { semana, semanaAnterior } = weekContaining(query.data ?? hoje);

    const [
      { placements: sales, previousCentavos: anteriorCentavos },
      clientesEmAtraso,
      risk,
      lastSync,
    ] = await Promise.all([
      this.repository.salesByPlacement(semana, semanaAnterior),
      this.repository.overdueSummary(hoje),
      this.repository.latestRiskCounts(),
      this.repository.lastCompleteReceivablesSync(),
    ]);
    // The same rows give the total and both lists, so they always add up.
    const vendasCentavos = sales.reduce(
      (total, { vendasCentavos: cents }) => total + cents,
      0,
    );
    const { porVendedor, porUf } = await this.splitSales(sales);

    return {
      semana,
      vendasCentavos,
      semanaAnterior: {
        ...semanaAnterior,
        vendasCentavos: anteriorCentavos,
      },
      variacaoPercentual: variacaoPercentual(vendasCentavos, anteriorCentavos),
      porVendedor,
      porUf,
      clientesEmAtraso,
      clientesEmRisco: {
        alto: risk.alto,
        medio: risk.medio,
        calculadoEm: risk.calculadoEm?.toISOString() ?? null,
      },
      ultimaSincronizacao: { titulosEm: lastSync?.toISOString() ?? null },
    };
  }

  async overdueClients(query: OverdueClientsQuery): Promise<OverdueClientList> {
    const hoje = businessDate(this.now());
    // The query schema trims the filter; an empty one means every salesperson.
    const vendedor =
      query.vendedor === undefined || query.vendedor === ""
        ? undefined
        : query.vendedor;
    const groups = await this.repository.overdueByClient(hoje, vendedor);
    if (groups.length === 0) {
      return { itens: [] };
    }

    const clients = await this.repository.findOverdueClients(
      groups.map(({ clienteId }) => clienteId),
    );
    const names = await this.repository.findSalespersonNames([
      ...new Set(clients.map(({ codigoVendedor }) => codigoVendedor)),
    ]);
    const clientsById = new Map(clients.map((client) => [client.id, client]));

    const itens: OverdueClient[] = groups.flatMap((group) => {
      const client = clientsById.get(group.clienteId);
      if (client === undefined) {
        return [];
      }
      return [
        {
          cliente: {
            id: client.id,
            codigoErp: client.codigoErp,
            razaoSocial: client.razaoSocial,
          },
          codigoVendedor: client.codigoVendedor,
          vendedorNome: names.get(client.codigoVendedor) ?? null,
          vencidoCentavos: group.vencidoCentavos,
          maiorAtrasoDias: daysBetween(group.vencimentoMaisAntigo, hoje),
        },
      ];
    });
    itens.sort(
      (first, second) =>
        second.maiorAtrasoDias - first.maiorAtrasoDias ||
        second.vencidoCentavos - first.vencidoCentavos ||
        compareText(first.cliente.razaoSocial, second.cliente.razaoSocial),
    );
    return { itens };
  }

  private async splitSales(
    sales: PlacementSalesRecord[],
  ): Promise<{ porVendedor: SalespersonSales[]; porUf: StateSales[] }> {
    if (sales.length === 0) {
      return { porVendedor: [], porUf: [] };
    }

    const bySalesperson = new Map<string, number>();
    const byState = new Map<string, number>();
    for (const { codigoVendedor, uf, vendasCentavos } of sales) {
      addTo(bySalesperson, codigoVendedor, vendasCentavos);
      addTo(byState, uf, vendasCentavos);
    }
    const names = await this.repository.findSalespersonNames([
      ...bySalesperson.keys(),
    ]);

    return {
      porVendedor: bySales(bySalesperson).map(([codigoVendedor, cents]) => ({
        codigoVendedor,
        vendedorNome: names.get(codigoVendedor) ?? null,
        vendasCentavos: cents,
      })),
      porUf: bySales(byState).map(([uf, cents]) => ({
        uf,
        vendasCentavos: cents,
      })),
    };
  }
}
