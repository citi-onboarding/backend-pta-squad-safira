import { vi } from "vitest";

import type {
  ChurnDatasetRow,
  ChurnReceivable,
} from "../scripts/data/build-churn-dataset.js";

export type ChurnFeatures = Omit<
  ChurnDatasetRow,
  "clienteId" | "dataCorte" | "regraMaisDe60Dias" | "rotulo" | "segmento" | "uf"
> & {
  segmento: string | null;
  uf: string | null;
};

type NumericColumn = Exclude<keyof ChurnFeatures, "segmento" | "uf">;
type EncodedColumn = NumericColumn | `segmento=${string}` | `uf=${string}`;

export interface ChurnModel {
  version: string;
  trainedAt: string;
  inputColumns: (keyof ChurnFeatures)[];
  encodedColumns: EncodedColumn[];
  means: Record<NumericColumn, number>;
  scales: Record<NumericColumn, number>;
  categories: Record<"segmento" | "uf", string[]>;
  coefficients: number[];
  intercept: number;
  thresholds: { medium: number; high: number };
}

export type RiskBand = "BAIXO" | "MEDIO" | "ALTO";

interface ChurnScore {
  probabilidade: number;
  faixa: RiskBand;
  motivoPrincipal: string;
}

interface RiskWrite extends ChurnScore {
  clienteId: string;
  calculadoEm: Date;
  versaoModelo: string;
}

interface Calculation {
  calculadoEm: Date;
  versaoModelo: string;
}

interface CoverageRun {
  tipo: "CARGA_HISTORICO" | "SINCRONIZACAO_TITULOS";
  iniciouEm: Date;
  terminouEm: Date | null;
  resultado: "SUCESSO" | "PARCIAL" | "EM_ANDAMENTO";
  pendencias: number;
  erros: number;
  relatorio: { modo: "COMPLETA" | "INCREMENTAL" } | null;
}

interface ScoringSource {
  clientes: { id: string; segmento: string; uf: string }[];
  titulos: ChurnReceivable[];
}

interface ChurnTransaction {
  readCoverageRuns(): Promise<CoverageRun[]>;
  findLatestCalculation(excludedVersion: string): Promise<Date | null>;
  readScoringSource(cutoff: string): Promise<ScoringSource>;
  saveScores(rows: RiskWrite[]): Promise<void>;
}

export interface ChurnRepository {
  withScoringTransaction<T>(
    operation: (transaction: ChurnTransaction) => Promise<T>,
  ): Promise<T>;
}

interface ChurnServiceModule {
  recalcularRisco(options: {
    repository: ChurnRepository;
    model: ChurnModel;
    now?: () => Date;
    logger?: {
      info: (fields: object, message: string) => void;
      warn: (fields: object, message: string) => void;
    };
  }): Promise<unknown>;
}

interface ChurnScoreModule {
  scoreChurn(features: ChurnFeatures, model: ChurnModel): ChurnScore;
}

interface ScheduleModule {
  startSchedule(options: { run: () => Promise<unknown>; intervalMs: number }): {
    stop(): Promise<void>;
  };
}

export async function loadChurnService(): Promise<ChurnServiceModule> {
  const modulePath = "../src/modules/churn/churn.service.ts";
  return (await import(modulePath)) as ChurnServiceModule;
}

export async function loadChurnScore(): Promise<ChurnScoreModule> {
  const modulePath = "../src/shared/churn/score.ts";
  return (await import(modulePath)) as ChurnScoreModule;
}

export async function loadSchedule(): Promise<ScheduleModule> {
  const modulePath = "../src/shared/schedule/start-schedule.ts";
  return (await import(modulePath)) as ScheduleModule;
}

export const dayMs = 24 * 60 * 60 * 1000;
export const runAt = new Date("2026-12-09T01:45:00.000Z");

export function syntheticModel(
  weights: Partial<Record<EncodedColumn, number>> = {},
): ChurnModel {
  const means = {
    diasDesdeUltimaCompra: 0,
    compras90Dias: 0,
    compras180Dias: 0,
    compras365Dias: 0,
    variacaoFaturamentoPct: 0,
    ticketMedioCentavos: 0,
    intervaloMedioDias: 0,
    percentualTitulosPagosComAtraso: 0,
    diasMediosAtraso: 0,
    valorVencidoCentavos: 0,
  };
  const numericColumns = Object.keys(means) as NumericColumn[];
  const categories = {
    segmento: ["Synthetic retail", "desconhecido"],
    uf: ["PE", "desconhecido"],
  };
  const encodedColumns: EncodedColumn[] = [
    ...numericColumns,
    "segmento=Synthetic retail",
    "segmento=desconhecido",
    "uf=PE",
    "uf=desconhecido",
  ];
  return {
    version: "synthetic-model",
    trainedAt: "2026-12-01",
    inputColumns: [...numericColumns, "segmento", "uf"],
    encodedColumns,
    means,
    scales: Object.fromEntries(
      numericColumns.map((column) => [column, 1]),
    ) as ChurnModel["scales"],
    categories,
    coefficients: encodedColumns.map((column) => weights[column] ?? 0),
    intercept: 0,
    thresholds: { medium: 0.35, high: 0.75 },
  };
}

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
  coverage = [historyRun(), receivableRun()],
  previous = [],
  source = {
    clientes: [
      { id: "synthetic-active-a", segmento: "Synthetic retail", uf: "PE" },
    ],
    titulos: [],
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
