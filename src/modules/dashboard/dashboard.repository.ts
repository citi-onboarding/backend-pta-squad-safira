import type { Database } from "../../shared/database/create-database.js";
import type {
  ClientPlacementRecord,
  ClientRevenueRecord,
  DashboardRepository,
  OverdueClientRecord,
  OverdueGroupRecord,
  RiskCountsRecord,
  WeekRange,
} from "./dashboard.service.js";

// Due and issue dates are stored as dates (no time), read back at midnight UTC.
function day(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function issuedIn(week: WeekRange) {
  return { emissao: { gte: day(week.inicio), lte: day(week.fim) } };
}

export class PrismaDashboardRepository implements DashboardRepository {
  constructor(private readonly database: Database) {}

  // RN-17: every receivable issued in the week counts, whatever its origin
  // or status; numero + parcela is unique, so none counts twice.
  async revenueByClient(week: WeekRange): Promise<ClientRevenueRecord[]> {
    const groups = await this.database.titulo.groupBy({
      by: ["clienteId"],
      where: issuedIn(week),
      _sum: { valorCentavos: true },
    });
    return groups.map(({ clienteId, _sum }) => ({
      clienteId,
      faturamentoCentavos: _sum.valorCentavos ?? 0,
    }));
  }

  async revenueTotal(week: WeekRange): Promise<number> {
    const { _sum } = await this.database.titulo.aggregate({
      where: issuedIn(week),
      _sum: { valorCentavos: true },
    });
    return _sum.valorCentavos ?? 0;
  }

  findClientPlacements(ids: string[]): Promise<ClientPlacementRecord[]> {
    return this.database.cliente.findMany({
      where: { id: { in: ids } },
      select: { id: true, codigoVendedor: true, uf: true },
    });
  }

  async findSalespersonNames(codes: string[]): Promise<Map<string, string>> {
    const users = await this.database.usuario.findMany({
      where: { codigoVendedor: { in: codes }, papel: "VENDEDOR", ativo: true },
      select: { codigoVendedor: true, nome: true },
    });
    return new Map(
      users.flatMap(({ codigoVendedor, nome }) =>
        codigoVendedor === null ? [] : [[codigoVendedor, nome] as const],
      ),
    );
  }

  // The same rule as listOverdueReceivables (src/shared/credit): unpaid ERP
  // receivables due before today, summed per client in the database.
  async overdueByClient(
    hoje: string,
    codigoVendedor?: string,
  ): Promise<OverdueGroupRecord[]> {
    const groups = await this.database.titulo.groupBy({
      by: ["clienteId"],
      where: {
        origem: "ERP",
        status: { not: "PAGO" },
        vencimento: { lt: day(hoje) },
        ...(codigoVendedor === undefined
          ? {}
          : { cliente: { codigoVendedor } }),
      },
      _sum: { valorCentavos: true },
      _min: { vencimento: true },
    });
    return groups.flatMap(({ clienteId, _sum, _min }) =>
      _min.vencimento === null
        ? []
        : [
            {
              clienteId,
              vencidoCentavos: _sum.valorCentavos ?? 0,
              vencimentoMaisAntigo: toDateOnly(_min.vencimento),
            },
          ],
    );
  }

  findOverdueClients(ids: string[]): Promise<OverdueClientRecord[]> {
    return this.database.cliente.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        codigoErp: true,
        razaoSocial: true,
        codigoVendedor: true,
      },
    });
  }

  // Only each client's latest calculation counts.
  async latestRiskCounts(): Promise<RiskCountsRecord> {
    const latest = await this.database.riscoChurn.groupBy({
      by: ["clienteId"],
      _max: { calculadoEm: true },
    });
    const latestRows = latest.flatMap(({ clienteId, _max }) =>
      _max.calculadoEm === null
        ? []
        : [{ clienteId, calculadoEm: _max.calculadoEm }],
    );
    if (latestRows.length === 0) {
      return { alto: 0, medio: 0, calculadoEm: null };
    }

    const bands = await this.database.riscoChurn.groupBy({
      by: ["faixa"],
      where: { OR: latestRows, faixa: { in: ["ALTO", "MEDIO"] } },
      _count: { _all: true },
    });
    const countOf = (faixa: "ALTO" | "MEDIO") =>
      bands.find((band) => band.faixa === faixa)?._count._all ?? 0;
    return {
      alto: countOf("ALTO"),
      medio: countOf("MEDIO"),
      calculadoEm: new Date(
        Math.max(...latestRows.map(({ calculadoEm }) => calculadoEm.getTime())),
      ),
    };
  }

  async lastCompleteReceivablesSync(): Promise<Date | null> {
    const run = await this.database.registroSincronizacao.findFirst({
      where: {
        tipo: "SINCRONIZACAO_TITULOS",
        resultado: { in: ["SUCESSO", "PARCIAL"] },
        terminouEm: { not: null },
      },
      orderBy: { terminouEm: "desc" },
      select: { terminouEm: true },
    });
    return run?.terminouEm ?? null;
  }
}
