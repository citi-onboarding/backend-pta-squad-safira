import type { Database } from "../../shared/database/create-database.js";
import { Prisma } from "../../shared/database/generated/client.js";
import type { FaixaRisco } from "../../shared/database/generated/enums.js";
import type {
  ChurnRiskListCriteria,
  ChurnRiskRecord,
  ChurnRiskRepository,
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

// calculadoEm is a timestamp without time zone holding UTC: the parameter is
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

  // One query for the whole list. Per client: the receivables (RN-17: the
  // cutoff between spreadsheet and ERP is applied when they are written, so
  // both origins count), the most recent contact of any calculation, and the
  // start of the current ALTO run (the oldest ALTO row after the newest
  // non-ALTO row up to this calculation).
  async listLatest(
    criteria: ChurnRiskListCriteria,
  ): Promise<ChurnRiskRecord[]> {
    const calculadoEm = utcTimestamp(criteria.calculadoEm);
    const portfolio =
      criteria.codigoVendedor === undefined
        ? Prisma.empty
        : Prisma.sql`AND c."codigoVendedor" = ${criteria.codigoVendedor}`;
    const client =
      criteria.clienteId === undefined
        ? Prisma.empty
        : Prisma.sql`AND c.id = ${criteria.clienteId}`;

    const rows = await this.database.$queryRaw<ListRow[]>`
      SELECT r.id AS "riscoId", r."calculadoEm", r.probabilidade,
        r.faixa::text AS faixa, r."motivoPrincipal",
        c.id AS "clienteId", c."codigoErp", c."razaoSocial", c.segmento,
        c."codigoVendedor",
        t."ultimaCompraEm", COALESCE(t.faturamento, 0)::bigint AS faturamento,
        k.em AS "contatoEm", k."porNome" AS "contatoPorNome",
        s.inicio AS "inicioSequenciaAltoEm"
      FROM "RiscoChurn" r
      JOIN "Cliente" c ON c.id = r."clienteId" AND c.status = 'ATIVO'
      LEFT JOIN LATERAL (
        SELECT MAX(emissao) AS "ultimaCompraEm",
          SUM("valorCentavos") FILTER (
            WHERE emissao BETWEEN ${criteria.faturamentoDesde}::date
              AND ${criteria.faturamentoAte}::date
          ) AS faturamento
        FROM "Titulo"
        WHERE "clienteId" = c.id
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
      WHERE r."calculadoEm" = ${calculadoEm}
        AND r.faixa IN ('ALTO', 'MEDIO')
        ${portfolio}
        ${client}`;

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

  // Conditional on an empty contact: of two simultaneous clicks, only one
  // writes and the first contact is kept.
  async recordContact(
    riscoId: string,
    userId: string,
    at: Date,
  ): Promise<boolean> {
    const { count } = await this.database.riscoChurn.updateMany({
      where: { id: riscoId, contatoRegistradoEm: null },
      data: { contatoRegistradoEm: at, contatoRegistradoPorId: userId },
    });
    return count === 1;
  }
}
