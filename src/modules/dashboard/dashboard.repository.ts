import type { Database } from "../../shared/database/create-database.js";
import { Prisma } from "../../shared/database/generated/client.js";
import type {
  DashboardRepository,
  OverdueClientRecord,
  OverdueGroupRecord,
  OverdueSummaryRecord,
  PlacementSalesRecord,
  RiskCountsRecord,
  WeekRange,
  WeekSalesRecord,
} from "./dashboard.service.js";

// Due and issue dates are stored as dates (no time), read back at midnight UTC.
function day(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// Every order placed, once, as (clienteId, dia, valor), from the first source
// that knows its number (the spreadsheet and the ERP share one numbering, so
// the number alone is the order, whatever client a later source records):
// 1. a spreadsheet order, on its date, with its lines that are not cancelled;
// 2. a portal order that reached the ERP, on that day in America/Recife, with
//    its total;
// 3. an order known only from its ERP receivables (placed directly in the
//    ERP), on their earliest issue date, with their sum. Spreadsheet
//    receivables never count: the spreadsheet orders cover their period.
// A later source skips the numbers an earlier one counted, so a spreadsheet
// order billed after the cutover, or a portal order's receivables, never
// count twice. HistoricoStatus.em is stored in UTC without a zone.
const ordersPlaced = Prisma.sql`
  WITH planilha_conhecidos AS (
    SELECT DISTINCT numero FROM "PedidoHistorico"
  ),
  planilha AS (
    SELECT "clienteId", numero, MIN(data) AS dia,
      SUM(quantidade::bigint * "precoUnitarioCentavos") AS valor
    FROM "PedidoHistorico"
    WHERE NOT cancelado
    GROUP BY "clienteId", numero
  ),
  portal AS (
    SELECT p."clienteId", p."numeroErp" AS numero,
      ((MAX(h.em) AT TIME ZONE 'UTC') AT TIME ZONE 'America/Recife')::date AS dia,
      p."totalCentavos"::bigint AS valor
    FROM "Pedido" p
    JOIN "HistoricoStatus" h ON h."pedidoId" = p.id AND h.para = 'ENVIADO_AO_ERP'
    WHERE p."numeroErp" IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM planilha_conhecidos k WHERE k.numero = p."numeroErp"
      )
    GROUP BY p.id
  ),
  titulos AS (
    SELECT t."clienteId", t."pedidoErp" AS numero, MIN(t.emissao) AS dia,
      SUM(t."valorCentavos")::bigint AS valor
    FROM "Titulo" t
    WHERE t.origem = 'ERP'
      AND NOT EXISTS (
        SELECT 1 FROM planilha_conhecidos k WHERE k.numero = t."pedidoErp"
      )
      AND NOT EXISTS (SELECT 1 FROM portal o WHERE o.numero = t."pedidoErp")
    GROUP BY t."clienteId", t."pedidoErp"
  ),
  pedidos AS (
    SELECT "clienteId", dia, valor FROM planilha
    UNION ALL SELECT "clienteId", dia, valor FROM portal
    UNION ALL SELECT "clienteId", dia, valor FROM titulos
  )`;

export class PrismaDashboardRepository implements DashboardRepository {
  constructor(private readonly database: Database) {}

  // Question 16 (2026-12-02): sales are the orders placed in the week. One
  // statement builds the orders once and sums both weeks by the client's
  // current salesperson and state, so the rows read one snapshot and always
  // add up (PM review of #31). The previous week ends the day before the week
  // starts. The dates go as text, so the session time zone cannot move them.
  async salesByPlacement(
    week: WeekRange,
    previous: WeekRange,
  ): Promise<WeekSalesRecord> {
    const rows = await this.database.$queryRaw<
      {
        naSemana: boolean;
        codigoVendedor: string;
        uf: string;
        vendasCentavos: bigint;
      }[]
    >`
      ${ordersPlaced}
      SELECT o.dia >= ${week.inicio}::date AS "naSemana",
        c."codigoVendedor", c.uf, SUM(o.valor)::bigint AS "vendasCentavos"
      FROM pedidos o
      JOIN "Cliente" c ON c.id = o."clienteId"
      WHERE o.dia BETWEEN ${previous.inicio}::date AND ${week.fim}::date
      GROUP BY 1, c."codigoVendedor", c.uf`;
    const placements: PlacementSalesRecord[] = [];
    let previousCentavos = 0;
    for (const { naSemana, codigoVendedor, uf, vendasCentavos } of rows) {
      if (naSemana) {
        placements.push({
          codigoVendedor,
          uf,
          vendasCentavos: Number(vendasCentavos),
        });
      } else {
        previousCentavos += Number(vendasCentavos);
      }
    }
    return { placements, previousCentavos };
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
  // S3T05: the ATIVO clients of the latest calculation (the largest
  // calculadoEm), the same rule as GET /clientes-em-risco without filters.
  async latestRiskCounts(): Promise<RiskCountsRecord> {
    const [row] = await this.database.$queryRaw<
      { alto: number; medio: number; calculadoEm: Date | null }[]
    >`
      WITH ultimo AS (SELECT MAX("calculadoEm") AS em FROM "RiscoChurn")
      SELECT COUNT(r.id) FILTER (WHERE r.faixa = 'ALTO')::int AS alto,
        COUNT(r.id) FILTER (WHERE r.faixa = 'MEDIO')::int AS medio,
        u.em AS "calculadoEm"
      FROM ultimo u
      LEFT JOIN "RiscoChurn" r ON r."calculadoEm" = u.em
        AND EXISTS (
          SELECT 1 FROM "Cliente" c WHERE c.id = r."clienteId" AND c.status = 'ATIVO'
        )
      GROUP BY u.em`;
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
