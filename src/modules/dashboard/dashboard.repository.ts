import type { Database } from "../../shared/database/create-database.js";
import type {
  DashboardRepository,
  OverdueClientRecord,
  OverdueGroupRecord,
  OverdueSummaryRecord,
  PlacementRevenueRecord,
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
  // or status; numero + parcela is unique, so none counts twice. One statement
  // sums by the client's current salesperson and state, so the rows read one
  // snapshot and take no parameter per client (PM review of #31).
  async revenueByPlacement(week: WeekRange): Promise<PlacementRevenueRecord[]> {
    const rows = await this.database.$queryRaw<
      { codigoVendedor: string; uf: string; faturamentoCentavos: bigint }[]
    >`
      SELECT c."codigoVendedor", c.uf,
        SUM(t."valorCentavos")::bigint AS "faturamentoCentavos"
      FROM "Titulo" t
      JOIN "Cliente" c ON c.id = t."clienteId"
      WHERE t.emissao BETWEEN ${day(week.inicio)}::date AND ${day(week.fim)}::date
      GROUP BY c."codigoVendedor", c.uf`;
    return rows.map(({ codigoVendedor, uf, faturamentoCentavos }) => ({
      codigoVendedor,
      uf,
      faturamentoCentavos: Number(faturamentoCentavos),
    }));
  }

  async revenueTotal(week: WeekRange): Promise<number> {
    const { _sum } = await this.database.titulo.aggregate({
      where: issuedIn(week),
      _sum: { valorCentavos: true },
    });
    return _sum.valorCentavos ?? 0;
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

  // The same filter as overdueByClient, counted in the database: the weekly
  // summary needs two numbers, not a row per client (PM review of #31).
  async overdueSummary(hoje: string): Promise<OverdueSummaryRecord> {
    const [row] = await this.database.$queryRaw<
      { quantidade: number; vencidoCentavos: bigint | null }[]
    >`
      SELECT COUNT(DISTINCT "clienteId")::int AS quantidade,
        SUM("valorCentavos")::bigint AS "vencidoCentavos"
      FROM "Titulo"
      WHERE origem = 'ERP' AND status <> 'PAGO' AND vencimento < ${day(hoje)}::date`;
    return {
      quantidade: row?.quantidade ?? 0,
      vencidoCentavos: Number(row?.vencidoCentavos ?? 0),
    };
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

  // Only each client's latest calculation counts. DISTINCT ON picks it in the
  // database, with no parameter per client and the maximum time computed
  // there too (PM review of #31: an OR per client passed PostgreSQL's
  // parameter limit, and Math.max(...rows) could overflow the stack).
  async latestRiskCounts(): Promise<RiskCountsRecord> {
    const [row] = await this.database.$queryRaw<
      { alto: number; medio: number; calculadoEm: Date | null }[]
    >`
      SELECT COUNT(*) FILTER (WHERE faixa = 'ALTO')::int AS alto,
        COUNT(*) FILTER (WHERE faixa = 'MEDIO')::int AS medio,
        MAX("calculadoEm") AS "calculadoEm"
      FROM (
        SELECT DISTINCT ON ("clienteId") faixa, "calculadoEm"
        FROM "RiscoChurn"
        ORDER BY "clienteId", "calculadoEm" DESC
      ) latest`;
    return {
      alto: row?.alto ?? 0,
      medio: row?.medio ?? 0,
      calculadoEm: row?.calculadoEm ?? null,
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
