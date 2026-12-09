import type {
  ChurnCustomer,
  ChurnReceivable,
} from "../../shared/churn/churn-features.js";
import {
  type ChurnCoverageRun,
  churnReceivableSelect,
  readChurnCoverageRuns,
  readSpreadsheetPaymentCutoff,
  toChurnReceivable,
} from "../../shared/churn/churn-source.js";
import type { ChurnScore } from "../../shared/churn/score.js";
import { toUtcDate } from "../../shared/credit/business-date.js";
import type { Database } from "../../shared/database/create-database.js";

const CHURN_LOCK_KEY = 4_202_612;

export interface RiskWrite extends ChurnScore {
  clienteId: string;
  calculadoEm: Date;
  versaoModelo: string;
}

export interface ChurnTransaction {
  readCoverageRuns(): Promise<ChurnCoverageRun[]>;
  findLatestCalculation(excludedVersion: string): Promise<Date | null>;
  readScoringSource(cutoff: string): Promise<{
    clientes: readonly ChurnCustomer[];
    titulos: readonly ChurnReceivable[];
    spreadsheetPaymentCutoff: string | null;
  }>;
  saveScores(rows: RiskWrite[]): Promise<void>;
}

export interface ChurnRepository {
  withScoringTransaction<T>(
    operation: (transaction: ChurnTransaction) => Promise<T>,
  ): Promise<T>;
}

export class PrismaChurnRepository implements ChurnRepository {
  constructor(private readonly database: Database) {}

  withScoringTransaction<T>(
    operation: (transaction: ChurnTransaction) => Promise<T>,
  ): Promise<T> {
    return this.database.$transaction(
      async (transaction) => {
        await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${CHURN_LOCK_KEY})`;
        return operation({
          readCoverageRuns: () => readChurnCoverageRuns(transaction),
          async findLatestCalculation(excludedVersion) {
            const latest = await transaction.riscoChurn.findFirst({
              where: { versaoModelo: { not: excludedVersion } },
              orderBy: { calculadoEm: "desc" },
              select: { calculadoEm: true },
            });
            return latest?.calculadoEm ?? null;
          },
          async readScoringSource(cutoff) {
            const customers = await transaction.cliente.findMany({
              where: { status: "ATIVO" },
              select: {
                id: true,
                segmento: true,
                uf: true,
                titulos: {
                  where: { emissao: { lte: toUtcDate(cutoff) } },
                  select: churnReceivableSelect,
                },
              },
            });
            return {
              clientes: customers.map(({ id, segmento, uf }) => ({
                id,
                segmento,
                uf,
              })),
              titulos: customers.flatMap(({ titulos }) =>
                titulos.map(toChurnReceivable),
              ),
              spreadsheetPaymentCutoff:
                await readSpreadsheetPaymentCutoff(transaction),
            };
          },
          async saveScores(rows) {
            await transaction.riscoChurn.createMany({
              data: rows.map((row) => ({
                ...row,
                contatoRegistradoEm: null,
                contatoRegistradoPorId: null,
              })),
            });
          },
        });
      },
      { isolationLevel: "ReadCommitted", timeout: 60_000 },
    );
  }
}
