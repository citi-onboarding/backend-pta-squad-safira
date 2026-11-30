import type {
  OverdueClientList,
  OverdueClientsQuery,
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

export function weekContaining(_date: string): WeekAndPrevious {
  throw new Error("Not implemented");
}

export function variacaoPercentual(
  _faturamentoCentavos: number,
  _anteriorCentavos: number,
): number | null {
  throw new Error("Not implemented");
}

export class DashboardService {
  constructor(
    private readonly repository: DashboardRepository,
    private readonly now: () => Date,
  ) {}

  weeklySummary(_query: WeekQuery): Promise<WeeklySummary> {
    return Promise.reject(new Error("Not implemented"));
  }

  overdueClients(_query: OverdueClientsQuery): Promise<OverdueClientList> {
    return Promise.reject(new Error("Not implemented"));
  }
}
