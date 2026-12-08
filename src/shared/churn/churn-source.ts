import { toDateOnly } from "../credit/business-date.js";
import type { Database } from "../database/create-database.js";
import type { ChurnReceivable } from "./churn-features.js";

export interface ChurnCoverageRun {
  tipo: string;
  iniciouEm: Date;
  terminouEm: Date | null;
  resultado: string;
  pendencias: number;
  erros: number;
  relatorio: unknown;
}

export function readChurnCoverageRuns(
  database: Pick<Database, "$queryRaw">,
): Promise<ChurnCoverageRun[]> {
  return database.$queryRaw<ChurnCoverageRun[]>`
    SELECT tipo::text AS tipo, "iniciouEm", "terminouEm",
      resultado::text AS resultado, pendencias, erros,
      CASE WHEN tipo = 'SINCRONIZACAO_TITULOS'
        THEN jsonb_build_object(
          'modo', relatorio->>'modo',
          'itensAlterados', relatorio->'itensAlterados',
          'falhaTipo', relatorio#>>'{falha,tipo}'
        ) END AS relatorio
    FROM "RegistroSincronizacao"
    WHERE tipo = 'SINCRONIZACAO_TITULOS'
      OR (tipo = 'CARGA_HISTORICO' AND "terminouEm" IS NOT NULL
        AND resultado IN ('SUCESSO', 'PARCIAL'))
  `;
}

export function receivableSyncVersion(
  runs: readonly ChurnCoverageRun[],
): string {
  return runs
    .filter(({ tipo }) => tipo === "SINCRONIZACAO_TITULOS")
    .map(({ iniciouEm, terminouEm, resultado }) =>
      JSON.stringify([iniciouEm, terminouEm, resultado]),
    )
    .sort()
    .join("\n");
}

function isFullReport(report: unknown): boolean {
  return (
    typeof report === "object" &&
    report !== null &&
    "modo" in report &&
    report.modo === "COMPLETA"
  );
}

function mayHaveWrittenBeforeFailure(report: unknown): boolean {
  return (
    typeof report === "object" &&
    report !== null &&
    (("itensAlterados" in report &&
      typeof report.itensAlterados === "number" &&
      report.itensAlterados > 0) ||
      ("falhaTipo" in report && report.falhaTipo === "EXECUCAO_INTERROMPIDA"))
  );
}

export function checkChurnCoverage(runs: readonly ChurnCoverageRun[]) {
  const finished = runs.filter(({ terminouEm }) => terminouEm !== null);
  const history = finished.some(
    ({ tipo, resultado }) =>
      tipo === "CARGA_HISTORICO" &&
      (resultado === "SUCESSO" || resultado === "PARCIAL"),
  );
  if (!history) return { ready: false, reason: "missing-history" } as const;

  if (
    runs.some(
      ({ tipo, resultado }) =>
        tipo === "SINCRONIZACAO_TITULOS" && resultado === "EM_ANDAMENTO",
    )
  ) {
    return { ready: false, reason: "receivable-sync-in-progress" } as const;
  }

  const sync = finished.filter(({ tipo }) => tipo === "SINCRONIZACAO_TITULOS");
  const successful = sync
    .filter(
      ({ resultado, pendencias, erros }) =>
        resultado === "SUCESSO" && pendencias === 0 && erros === 0,
    )
    .sort(
      (left, right) => right.iniciouEm.getTime() - left.iniciouEm.getTime(),
    );

  const full = successful.find(({ relatorio }) => isFullReport(relatorio));
  const latest = successful[0];
  if (!full || !latest) {
    return { ready: false, reason: "missing-full-receivable-sync" } as const;
  }
  const unresolved = sync.some(
    ({ resultado, iniciouEm, pendencias, erros }) =>
      resultado === "PARCIAL" &&
      iniciouEm >= full.iniciouEm &&
      (pendencias > 0 || erros > 0),
  );
  if (unresolved) {
    return {
      ready: false,
      reason: "unresolved-partial-receivable-sync",
    } as const;
  }
  if (
    sync.some(
      ({ resultado, iniciouEm, relatorio }) =>
        resultado === "FALHA" &&
        iniciouEm >= full.iniciouEm &&
        mayHaveWrittenBeforeFailure(relatorio),
    )
  ) {
    return { ready: false, reason: "interrupted-receivable-sync" } as const;
  }
  return { ready: true, latestSyncStartedAt: latest.iniciouEm } as const;
}

export const churnReceivableSelect = {
  clienteId: true,
  pedidoErp: true,
  emissao: true,
  vencimento: true,
  pagamento: true,
  valorCentavos: true,
  origem: true,
} as const;

export async function readSpreadsheetPaymentCutoff(
  database: Pick<Database, "titulo">,
): Promise<string | null> {
  const { _max } = await database.titulo.aggregate({
    where: { origem: "PLANILHA" },
    _max: { pagamento: true },
  });
  return _max.pagamento === null ? null : toDateOnly(_max.pagamento);
}

export function toChurnReceivable(
  title: Omit<ChurnReceivable, "emissao" | "vencimento" | "pagamento"> & {
    emissao: Date;
    vencimento: Date;
    pagamento: Date | null;
  },
): ChurnReceivable {
  return {
    ...title,
    emissao: toDateOnly(title.emissao),
    vencimento: toDateOnly(title.vencimento),
    pagamento: title.pagamento === null ? null : toDateOnly(title.pagamento),
  };
}
