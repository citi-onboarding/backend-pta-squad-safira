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
  database: Pick<Database, "registroSincronizacao">,
): Promise<ChurnCoverageRun[]> {
  return database.registroSincronizacao.findMany({
    where: {
      tipo: { in: ["CARGA_HISTORICO", "SINCRONIZACAO_TITULOS"] },
      terminouEm: { not: null },
      resultado: { in: ["SUCESSO", "PARCIAL"] },
    },
    select: {
      tipo: true,
      iniciouEm: true,
      terminouEm: true,
      resultado: true,
      pendencias: true,
      erros: true,
      relatorio: true,
    },
  });
}

function isFullReport(report: unknown): boolean {
  return (
    typeof report === "object" &&
    report !== null &&
    "modo" in report &&
    report.modo === "COMPLETA"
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
  return { ready: true, latestSyncStartedAt: latest.iniciouEm } as const;
}

export const churnReceivableSelect = {
  clienteId: true,
  pedidoErp: true,
  emissao: true,
  vencimento: true,
  pagamento: true,
  valorCentavos: true,
} as const;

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
