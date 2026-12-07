import type { Database } from "../../shared/database/create-database.js";
import { Prisma } from "../../shared/database/generated/client.js";
import type { FaixaRisco } from "../../shared/database/generated/enums.js";
import type {
  ChurnRiskItemCriteria,
  ChurnRiskListCriteria,
  ChurnRiskRecord,
  ChurnRiskRepository,
  RevenueWindow,
  RiskForContact,
} from "./risk.service.js";

interface ListRow {
  riscoId: string;
  calculadoEm: Date;
  probabilidade: number;
  faixa: "ALTO" | "MEDIO";
  motivoPrincipal: string;
  clienteId: string;
  codigoErp: string;
  razaoSocial: string;
  segmento: string;
  codigoVendedor: string;
  ultimaCompraEm: Date | null;
  faturamento: bigint;
  contatoEm: Date | null;
  contatoPorNome: string | null;
  inicioSequenciaAltoEm: Date | null;
}

// The timestamps are stored without time zone, holding UTC: a parameter is
// sent as text and converted in UTC, whatever the session time zone.
function utcTimestamp(date: Date): Prisma.Sql {
  return Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
}

export class PrismaChurnRiskRepository implements ChurnRiskRepository {
  constructor(private readonly database: Database) {}

  async latestCalculationAt(): Promise<Date | null> {
    const { _max } = await this.database.riscoChurn.aggregate({
      _max: { calculadoEm: true },
    });
    return _max.calculadoEm;
  }

  async listLatest(
    criteria: ChurnRiskListCriteria,
  ): Promise<ChurnRiskRecord[]> {
    const portfolio =
      criteria.codigoVendedor === undefined
        ? Prisma.empty
        : Prisma.sql`AND c."codigoVendedor" = ${criteria.codigoVendedor}`;
    return this.selectItems(
      Prisma.sql`r."calculadoEm" = ${utcTimestamp(criteria.calculadoEm)}
        AND r.faixa IN ('ALTO', 'MEDIO')
        AND c.status = 'ATIVO'
        ${portfolio}`,
      criteria,
    );
  }

  // By the risk id only: the contact write already checked that the row is a
  // list item, so the answer always describes the row that was written.
  async findListItem(
    criteria: ChurnRiskItemCriteria,
  ): Promise<ChurnRiskRecord | null> {
    const [record] = await this.selectItems(
      Prisma.sql`r.id = ${criteria.riscoId} AND r.faixa IN ('ALTO', 'MEDIO')`,
      criteria,
    );
    return record ?? null;
  }

  // One query for every item. Per client: the receivables (RN-17: the cutoff
  // between spreadsheet and ERP is applied when they are written, so both
  // origins count), the most recent contact of any calculation, and the start
  // of the current ALTO run (the oldest ALTO row after the newest non-ALTO row
  // up to this calculation). The last purchase follows the churn dataset
  // (DATA-05): one order (pedidoErp) is one purchase, dated by its earliest
  // receivable, so a later installment or a credit note does not move it.
  private async selectItems(
    where: Prisma.Sql,
    window: RevenueWindow,
  ): Promise<ChurnRiskRecord[]> {
    const rows = await this.database.$queryRaw<ListRow[]>`
      SELECT r.id AS "riscoId", r."calculadoEm", r.probabilidade,
        r.faixa::text AS faixa, r."motivoPrincipal",
        c.id AS "clienteId", c."codigoErp", c."razaoSocial", c.segmento,
        c."codigoVendedor",
        t."ultimaCompraEm", COALESCE(t.faturamento, 0)::bigint AS faturamento,
        k.em AS "contatoEm", k."porNome" AS "contatoPorNome",
        s.inicio AS "inicioSequenciaAltoEm"
      FROM "RiscoChurn" r
      JOIN "Cliente" c ON c.id = r."clienteId"
      LEFT JOIN LATERAL (
        SELECT
          (
            SELECT MAX(pedido.primeiraEmissao)
            FROM (
              SELECT MIN(emissao) AS primeiraEmissao
              FROM "Titulo"
              WHERE "clienteId" = c.id
              GROUP BY "pedidoErp"
            ) pedido
          ) AS "ultimaCompraEm",
          (
            SELECT SUM("valorCentavos")
            FROM "Titulo"
            WHERE "clienteId" = c.id
              AND emissao BETWEEN ${window.faturamentoDesde}::date
                AND ${window.faturamentoAte}::date
          ) AS faturamento
      ) t ON true
      LEFT JOIN LATERAL (
        SELECT x."contatoRegistradoEm" AS em, u.nome AS "porNome"
        FROM "RiscoChurn" x
        JOIN "Usuario" u ON u.id = x."contatoRegistradoPorId"
        WHERE x."clienteId" = c.id AND x."contatoRegistradoEm" IS NOT NULL
        ORDER BY x."contatoRegistradoEm" DESC
        LIMIT 1
      ) k ON true
      LEFT JOIN LATERAL (
        SELECT MIN(a."calculadoEm") AS inicio
        FROM "RiscoChurn" a
        WHERE a."clienteId" = c.id
          AND a.faixa = 'ALTO'
          AND a."calculadoEm" <= r."calculadoEm"
          AND a."calculadoEm" > COALESCE((
            SELECT MAX(b."calculadoEm")
            FROM "RiscoChurn" b
            WHERE b."clienteId" = c.id
              AND b.faixa <> 'ALTO'
              AND b."calculadoEm" <= r."calculadoEm"
          ), '-infinity'::timestamp)
      ) s ON r.faixa = 'ALTO'
      WHERE ${where}`;

    return rows.map((row) => ({
      riscoId: row.riscoId,
      calculadoEm: row.calculadoEm,
      probabilidade: row.probabilidade,
      faixa: row.faixa,
      motivoPrincipal: row.motivoPrincipal,
      cliente: {
        id: row.clienteId,
        codigoErp: row.codigoErp,
        razaoSocial: row.razaoSocial,
        segmento: row.segmento,
      },
      codigoVendedor: row.codigoVendedor,
      ultimaCompraEm: row.ultimaCompraEm,
      faturamento12MesesCentavos: Number(row.faturamento),
      contato:
        row.contatoEm === null || row.contatoPorNome === null
          ? null
          : { em: row.contatoEm, porNome: row.contatoPorNome },
      inicioSequenciaAltoEm: row.inicioSequenciaAltoEm,
    }));
  }

  async findSalespersonNames(codes: string[]): Promise<Map<string, string>> {
    const users = await this.database.usuario.findMany({
      where: { codigoVendedor: { in: codes }, ativo: true },
      select: { codigoVendedor: true, nome: true },
    });
    return new Map(
      users.flatMap(({ codigoVendedor, nome }) =>
        codigoVendedor === null ? [] : [[codigoVendedor, nome] as const],
      ),
    );
  }

  async findRiskForContact(riscoId: string): Promise<RiskForContact | null> {
    const [row] = await this.database.$queryRaw<
      {
        riscoId: string;
        clienteId: string;
        calculadoEm: Date;
        faixa: FaixaRisco;
        clienteAtivo: boolean;
        maisRecenteDoCliente: boolean;
        contatoRegistrado: boolean;
      }[]
    >`
      SELECT r.id AS "riscoId", r."clienteId", r."calculadoEm",
        r.faixa::text AS faixa,
        c.status = 'ATIVO' AS "clienteAtivo",
        NOT EXISTS (
          SELECT 1 FROM "RiscoChurn" n
          WHERE n."clienteId" = r."clienteId" AND n."calculadoEm" > r."calculadoEm"
        ) AS "maisRecenteDoCliente",
        r."contatoRegistradoEm" IS NOT NULL AS "contatoRegistrado"
      FROM "RiscoChurn" r
      JOIN "Cliente" c ON c.id = r."clienteId"
      WHERE r.id = ${riscoId}`;
    return row ?? null;
  }

  // One statement checks and writes: the risk must still be an item of the
  // current list (the latest calculation, the client's newest row, ALTO or
  // MEDIO, an ATIVO client) and have no contact. Of two simultaneous clicks
  // only one writes, and a recalculation or a status change at the same
  // moment leaves the row untouched.
  async recordContact(
    riscoId: string,
    userId: string,
    at: Date,
    calculadoEm: Date,
  ): Promise<boolean> {
    const count = await this.database.$executeRaw`
      UPDATE "RiscoChurn" r
      SET "contatoRegistradoEm" = ${utcTimestamp(at)},
        "contatoRegistradoPorId" = ${userId}
      WHERE r.id = ${riscoId}
        AND r."contatoRegistradoEm" IS NULL
        AND r.faixa IN ('ALTO', 'MEDIO')
        AND r."calculadoEm" = ${utcTimestamp(calculadoEm)}
        AND r."calculadoEm" = (SELECT MAX("calculadoEm") FROM "RiscoChurn")
        AND EXISTS (
          SELECT 1 FROM "Cliente" c
          WHERE c.id = r."clienteId" AND c.status = 'ATIVO'
        )
        AND NOT EXISTS (
          SELECT 1 FROM "RiscoChurn" n
          WHERE n."clienteId" = r."clienteId"
            AND n."calculadoEm" > r."calculadoEm"
        )`;
    return count === 1;
  }
}
