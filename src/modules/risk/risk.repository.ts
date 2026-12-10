import { VERSAO_MODELO_SEED } from "../../shared/churn/model-version.js";
import type { Database } from "../../shared/database/create-database.js";
import { Prisma } from "../../shared/database/generated/client.js";
import type {
  FaixaRisco,
  ResultadoContato,
} from "../../shared/database/generated/enums.js";
import type {
  ChurnRiskItemCriteria,
  ChurnRiskListCriteria,
  ChurnRiskRecord,
  ChurnRiskRepository,
  ContactInput,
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
  contatoResultado: ResultadoContato | null;
  contatoProximaAcao: string | null;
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
      criteria.codigosVendedor === undefined
        ? Prisma.empty
        : Prisma.sql`AND c."codigoVendedor" = ANY(${criteria.codigosVendedor})`;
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
  // origins count; the last purchase is the latest issue date, as in the
  // profile), the most recent contact of any calculation, and the start of
  // the current ALTO run. The run ends at the newest calculation, up to this
  // one, in which the client was not ALTO, another band or no row at all
  // (weekly calculations in a row). Once a real calculation exists, the seed
  // rows count neither in the run nor as calculations.
  private async selectItems(
    where: Prisma.Sql,
    window: RevenueWindow,
  ): Promise<ChurnRiskRecord[]> {
    const rows = await this.database.$queryRaw<ListRow[]>`
      WITH contagem AS (
        SELECT EXISTS (
          SELECT 1 FROM "RiscoChurn" WHERE "versaoModelo" <> ${VERSAO_MODELO_SEED}
        ) AS "haCalculoReal"
      ),
      calculos AS MATERIALIZED (
        SELECT DISTINCT g."calculadoEm"
        FROM "RiscoChurn" g, contagem
        WHERE NOT (contagem."haCalculoReal" AND g."versaoModelo" = ${VERSAO_MODELO_SEED})
      )
      SELECT r.id AS "riscoId", r."calculadoEm", r.probabilidade,
        r.faixa::text AS faixa, r."motivoPrincipal",
        c.id AS "clienteId", c."codigoErp", c."razaoSocial", c.segmento,
        c."codigoVendedor",
        t."ultimaCompraEm", COALESCE(t.faturamento, 0)::bigint AS faturamento,
        k.em AS "contatoEm", k."porNome" AS "contatoPorNome",
        k.resultado AS "contatoResultado", k."proximaAcao" AS "contatoProximaAcao",
        s.inicio AS "inicioSequenciaAltoEm"
      FROM "RiscoChurn" r
      JOIN "Cliente" c ON c.id = r."clienteId"
      LEFT JOIN LATERAL (
        SELECT
          (
            SELECT MAX(emissao) FROM "Titulo" WHERE "clienteId" = c.id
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
        SELECT x."contatoRegistradoEm" AS em, u.nome AS "porNome",
          x."contatoResultado"::text AS resultado,
          x."contatoProximaAcao" AS "proximaAcao"
        FROM "RiscoChurn" x
        JOIN "Usuario" u ON u.id = x."contatoRegistradoPorId"
        WHERE x."clienteId" = c.id AND x."contatoRegistradoEm" IS NOT NULL
        ORDER BY x."contatoRegistradoEm" DESC
        LIMIT 1
      ) k ON true
      LEFT JOIN LATERAL (
        SELECT MIN(a."calculadoEm") AS inicio
        FROM calculos a
        WHERE r.faixa = 'ALTO'
          AND a."calculadoEm" <= r."calculadoEm"
          AND a."calculadoEm" > COALESCE((
            SELECT g."calculadoEm"
            FROM calculos g
            WHERE g."calculadoEm" <= r."calculadoEm"
              AND NOT EXISTS (
                SELECT 1 FROM "RiscoChurn" b
                WHERE b."clienteId" = c.id
                  AND b."calculadoEm" = g."calculadoEm"
                  AND b.faixa = 'ALTO'
              )
            ORDER BY g."calculadoEm" DESC
            LIMIT 1
          ), '-infinity'::timestamp)
      ) s ON true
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
          : {
              em: row.contatoEm,
              porNome: row.contatoPorNome,
              resultado: row.contatoResultado,
              proximaAcao: row.contatoProximaAcao,
            },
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
        codigoVendedor: string;
        clienteAtivo: boolean;
        contatoRegistrado: boolean;
      }[]
    >`
      SELECT r.id AS "riscoId", r."clienteId", r."calculadoEm",
        r.faixa::text AS faixa, c."codigoVendedor",
        c.status = 'ATIVO' AS "clienteAtivo",
        r."contatoRegistradoEm" IS NOT NULL AS "contatoRegistrado"
      FROM "RiscoChurn" r
      JOIN "Cliente" c ON c.id = r."clienteId"
      WHERE r.id = ${riscoId}`;
    return row ?? null;
  }

  // One statement checks and writes: the risk must still be an item of the
  // current list (the latest calculation, so the client's newest row; ALTO or
  // MEDIO; an ATIVO client) and have no contact. Of two simultaneous clicks
  // only one writes, and a recalculation or a status change at the same
  // moment leaves the row untouched.
  async recordContact(
    riscoId: string,
    userId: string,
    at: Date,
    calculadoEm: Date,
    contato: ContactInput,
  ): Promise<boolean> {
    const count = await this.database.$executeRaw`
      UPDATE "RiscoChurn" r
      SET "contatoRegistradoEm" = ${utcTimestamp(at)},
        "contatoRegistradoPorId" = ${userId},
        "contatoResultado" = ${contato.resultado}::"ResultadoContato",
        "contatoProximaAcao" = ${contato.proximaAcao}
      WHERE r.id = ${riscoId}
        AND r."contatoRegistradoEm" IS NULL
        AND r.faixa IN ('ALTO', 'MEDIO')
        AND r."calculadoEm" = ${utcTimestamp(calculadoEm)}
        AND r."calculadoEm" = (SELECT MAX("calculadoEm") FROM "RiscoChurn")
        AND EXISTS (
          SELECT 1 FROM "Cliente" c
          WHERE c.id = r."clienteId" AND c.status = 'ATIVO'
        )`;
    return count === 1;
  }
}
