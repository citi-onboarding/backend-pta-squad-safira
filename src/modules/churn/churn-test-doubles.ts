import { vi } from "vitest";

import type { ChurnCoverageRun } from "../../shared/churn/churn-source.js";
import type {
  ChurnRepository,
  ChurnTransaction,
  RiskWrite,
} from "./churn.repository.js";

type Calculation = Pick<RiskWrite, "calculadoEm" | "versaoModelo">;
type ScoringSource = Awaited<ReturnType<ChurnTransaction["readScoringSource"]>>;

interface CoverageRun extends ChurnCoverageRun {
  tipo: "CARGA_HISTORICO" | "SINCRONIZACAO_TITULOS";
  resultado: "SUCESSO" | "PARCIAL" | "EM_ANDAMENTO" | "FALHA";
  relatorio: {
    modo?: "COMPLETA" | "INCREMENTAL";
    itensAlterados?: number;
    falhaTipo?: "EXECUCAO_INTERROMPIDA";
  } | null;
}

export const dayMs = 24 * 60 * 60 * 1000;
export const runAt = new Date("2026-12-09T01:45:00.000Z");

export function historyRun(changes: Partial<CoverageRun> = {}): CoverageRun {
  return {
    tipo: "CARGA_HISTORICO",
    iniciouEm: new Date("2026-12-01T10:00:00Z"),
    terminouEm: new Date("2026-12-01T10:01:00Z"),
    resultado: "SUCESSO",
    pendencias: 0,
    erros: 0,
    relatorio: null,
    ...changes,
  };
}

export function receivableRun(changes: Partial<CoverageRun> = {}): CoverageRun {
  return {
    ...historyRun(),
    tipo: "SINCRONIZACAO_TITULOS",
    relatorio: { modo: "COMPLETA" },
    ...changes,
  };
}

export function churnFixture({
  coverage = [
    historyRun(),
    receivableRun({
      iniciouEm: new Date(runAt.getTime() - 60_000),
      terminouEm: runAt,
    }),
  ],
  previous = [],
  source = {
    clientes: [
      { id: "synthetic-active-a", segmento: "Synthetic retail", uf: "PE" },
    ],
    titulos: [],
    spreadsheetPaymentCutoff: null,
  },
}: {
  coverage?: CoverageRun[];
  previous?: Calculation[];
  source?: ScoringSource;
} = {}) {
  const committed = [...previous];
  const transaction = {
    readCoverageRuns: vi.fn(() => Promise.resolve(coverage)),
    findLatestCalculation: vi.fn((excludedVersion: string) =>
      Promise.resolve(
        committed
          .filter(({ versaoModelo }) => versaoModelo !== excludedVersion)
          .sort(
            (left, right) =>
              right.calculadoEm.getTime() - left.calculadoEm.getTime(),
          )[0]?.calculadoEm ?? null,
      ),
    ),
    readScoringSource: vi.fn((_cutoff: string) => Promise.resolve(source)),
    saveScores: vi.fn((rows: RiskWrite[]) => {
      committed.push(...rows);
      return Promise.resolve();
    }),
  };
  const repository: ChurnRepository = {
    withScoringTransaction: (operation) => operation(transaction),
  };
  const logger = { info: vi.fn(), warn: vi.fn() };
  return { repository, transaction, committed, logger };
}
