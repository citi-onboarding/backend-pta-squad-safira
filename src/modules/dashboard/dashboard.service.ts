import {
  businessDate,
  daysBetween,
} from "../../shared/credit/business-date.js";
import type {
  OverdueClient,
  OverdueClientList,
  OverdueClientsQuery,
  SalespersonRevenue,
  StateRevenue,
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

/** Revenue of one client in a week, summed in the database. */
export interface ClientRevenueRecord {
  clienteId: string;
  faturamentoCentavos: number;
}

/** Where a client's revenue goes: its current salesperson and its state. */
export interface ClientPlacementRecord {
  id: string;
  codigoVendedor: string;
  uf: string;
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
  revenueByClient(week: WeekRange): Promise<ClientRevenueRecord[]>;
  revenueTotal(week: WeekRange): Promise<number>;
  findClientPlacements(ids: string[]): Promise<ClientPlacementRecord[]>;
  /** Names of active portal users with the VENDEDOR role, by their code. */
  findSalespersonNames(codes: string[]): Promise<Map<string, string>>;
  /** Unpaid ERP receivables due before `hoje`, grouped by client. */
  overdueByClient(
    hoje: string,
    codigoVendedor?: string,
  ): Promise<OverdueGroupRecord[]>;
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
 * from zero; null when the previous week's revenue is zero or negative
 * (a credit note can make it negative, and dividing by it inverts the sign).
 */
export function variacaoPercentual(
  faturamentoCentavos: number,
  anteriorCentavos: number,
): number | null {
  if (anteriorCentavos <= 0) {
    return null;
  }
  const difference = faturamentoCentavos - anteriorCentavos;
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

// Largest revenue first, then by key, so the order never changes.
function byRevenue(totals: Map<string, number>): [string, number][] {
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

    const [revenue, anteriorCentavos, overdue, risk, lastSync] =
      await Promise.all([
        this.repository.revenueByClient(semana),
        this.repository.revenueTotal(semanaAnterior),
        this.repository.overdueByClient(hoje),
        this.repository.latestRiskCounts(),
        this.repository.lastCompleteReceivablesSync(),
      ]);
    const faturamentoCentavos = revenue.reduce(
      (total, { faturamentoCentavos: cents }) => total + cents,
      0,
    );
    const { porVendedor, porUf } = await this.splitRevenue(revenue);

    return {
      semana,
      faturamentoCentavos,
      semanaAnterior: {
        ...semanaAnterior,
        faturamentoCentavos: anteriorCentavos,
      },
      variacaoPercentual: variacaoPercentual(
        faturamentoCentavos,
        anteriorCentavos,
      ),
      porVendedor,
      porUf,
      clientesEmAtraso: {
        quantidade: overdue.length,
        vencidoCentavos: overdue.reduce(
          (total, { vencidoCentavos }) => total + vencidoCentavos,
          0,
        ),
      },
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
    // An empty filter means every salesperson.
    const filter = query.vendedor?.trim();
    const vendedor = filter === "" ? undefined : filter;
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

  private async splitRevenue(
    revenue: ClientRevenueRecord[],
  ): Promise<{ porVendedor: SalespersonRevenue[]; porUf: StateRevenue[] }> {
    if (revenue.length === 0) {
      return { porVendedor: [], porUf: [] };
    }

    const placements = await this.repository.findClientPlacements(
      revenue.map(({ clienteId }) => clienteId),
    );
    const placementById = new Map(
      placements.map((placement) => [placement.id, placement]),
    );
    const bySalesperson = new Map<string, number>();
    const byState = new Map<string, number>();
    for (const { clienteId, faturamentoCentavos } of revenue) {
      const placement = placementById.get(clienteId);
      if (placement !== undefined) {
        addTo(bySalesperson, placement.codigoVendedor, faturamentoCentavos);
        addTo(byState, placement.uf, faturamentoCentavos);
      }
    }
    const names = await this.repository.findSalespersonNames([
      ...bySalesperson.keys(),
    ]);

    return {
      porVendedor: byRevenue(bySalesperson).map(([codigoVendedor, cents]) => ({
        codigoVendedor,
        vendedorNome: names.get(codigoVendedor) ?? null,
        faturamentoCentavos: cents,
      })),
      porUf: byRevenue(byState).map(([uf, cents]) => ({
        uf,
        faturamentoCentavos: cents,
      })),
    };
  }
}
