import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CustomerRecord } from "../../src/modules/triage/customer-identification.js";
import { createDocumentStorage } from "../../src/modules/triage/document-storage.js";
import { createTriageService } from "../../src/modules/triage/triage.service.js";
import type {
  NewTriage,
  TriageRepository,
} from "../../src/modules/triage/triage.service.js";
import type { TriageModelClient } from "../../src/modules/triage/triage-agent.js";

export interface ReferenceCustomer {
  codigo: string;
  razao_social: string;
  cnpj: string;
  cidade: string;
  uf: string | null;
  situacao: "ATIVO" | "BLOQUEADO" | "INATIVO";
}

export interface MeasuredRun {
  tipo: string | null;
  erro: string | null;
  modelo: string | null;
  duracaoMs: number;
  tentativas: number | null;
  tokensEntrada: number | null;
  tokensSaida: number | null;
  custoEstimadoMicrodolares: number | null;
}

export interface MeasurementInput {
  execute: boolean;
  documents: readonly Buffer[];
  customers: readonly ReferenceCustomer[];
  client: TriageModelClient;
  model: string;
  fallbackModel: string;
  log: (line: string) => void;
}

function median(sorted: readonly number[]): number {
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1
    ? upper
    : Math.round(((sorted[middle - 1] ?? 0) + upper) / 2);
}

export function summarizeRuns(runs: readonly MeasuredRun[]) {
  const durations = runs
    .map(({ duracaoMs }) => duracaoMs)
    .sort((a, b) => a - b);
  const costs = runs.flatMap(({ custoEstimadoMicrodolares: cost }) =>
    cost === null ? [] : [cost],
  );
  return {
    documents: runs.length,
    errors: runs.filter(({ erro }) => erro !== null).length,
    p50Ms: median(durations),
    maxMs: durations.at(-1) ?? 0,
    meanCostMicrodollars:
      runs.length === 0 || costs.length !== runs.length
        ? null
        : Math.round(costs.reduce((sum, cost) => sum + cost, 0) / costs.length),
  };
}

/** The customer registry in memory, and a store that keeps each execution. */
function memoryRepository(
  customers: readonly ReferenceCustomer[],
  executions: NewTriage["execucao"][],
): TriageRepository {
  const records: CustomerRecord[] = customers.map((customer) => ({
    id: randomUUID(),
    codigoErp: customer.codigo,
    razaoSocial: customer.razao_social,
    cnpj: customer.cnpj.replace(/\D/g, ""),
    cidade: customer.cidade,
    // Some registry entries have no state; the contract needs two letters.
    uf: customer.uf ?? "--",
    status: customer.situacao,
    codigoVendedor: "V0000",
  }));
  return {
    findByCnpj: (cnpj) =>
      Promise.resolve(records.find((record) => record.cnpj === cnpj) ?? null),
    listForNameSearch: () => Promise.resolve(records),
    findContractTerms: () => Promise.resolve([]),
    contractNumberExists: () => Promise.resolve(false),
    findCustomerById: () => Promise.resolve(null),
    documentExists: () => Promise.resolve(false),
    findById: () => Promise.resolve(null),
    updateReview: () => Promise.resolve(null),
    record(triage) {
      executions.push(triage.execucao);
      return Promise.resolve({ ...triage, cliente: null });
    },
  };
}

/**
 * Runs the production triage service once per document, one at a time, with
 * nothing reused between runs. The agent sends no cache control, so every run
 * is a cold-cache run.
 */
export async function measureTriage({
  execute,
  documents,
  customers,
  client,
  model,
  fallbackModel,
  log,
}: MeasurementInput): Promise<MeasuredRun[]> {
  const count = `${String(documents.length)} document${documents.length === 1 ? "" : "s"}`;
  if (!execute) {
    log(`Dry run: ${count} would be sent to ${model}. Add --execute to run.`);
    return [];
  }

  const executions: NewTriage["execucao"][] = [];
  const directory = await mkdtemp(join(tmpdir(), "triage-measurement-"));
  try {
    const service = createTriageService({
      repository: memoryRepository(customers, executions),
      storage: createDocumentStorage(directory),
      client,
      model,
      fallbackModel,
      logger: {
        warn: (_fields, message) => {
          log(message);
        },
      },
    });
    const viewer = {
      id: randomUUID(),
      papel: "GERENTE",
      codigoVendedor: null,
    } as const;

    const runs: MeasuredRun[] = [];
    log(`Sending ${count}.`);
    for (const [index, bytes] of documents.entries()) {
      // File names carry customer names, so only the position is used.
      const filename = `document-${String(index + 1)}.pdf`;
      await service.submit({ filename, bytes }, viewer);
      const execution = executions.at(-1);
      if (!execution) throw new Error("The triage did not record a run.");
      const run: MeasuredRun = {
        tipo: execution.resultado.tipo,
        erro: execution.erro,
        modelo: execution.modelo,
        duracaoMs: execution.duracaoMs,
        tentativas: execution.tentativas,
        tokensEntrada: execution.tokensEntrada,
        tokensSaida: execution.tokensSaida,
        custoEstimadoMicrodolares: execution.custoEstimadoMicrodolares,
      };
      runs.push(run);
      log(`#${String(index + 1)} ${JSON.stringify(run)}`);
    }
    return runs;
  } finally {
    // The stored copies are client documents.
    await rm(directory, { recursive: true, force: true });
  }
}
