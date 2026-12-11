import { describe, expect, it, vi } from "vitest";

import type { Database } from "../../shared/database/create-database.js";
import { ContractCreateError } from "./contracts.errors.js";
import { PrismaContractsRepository } from "./contracts.repository.js";
import type { NewContract } from "./contracts.service.js";

const documentoId = "40000000-0000-4000-8000-000000000001";

const input: NewContract = {
  numero: "CT-EX-01",
  clienteId: "20000000-0000-4000-8000-000000000001",
  inicio: "2026-10-01",
  fim: "2027-01-14",
  avisoPrevioDias: 30,
  antecedenciaAvisoDias: 30,
  renovacaoAutomatica: false,
  temAditivo: false,
  arquivo: "CT-EX-01.pdf",
  documentoId,
  dataLimiteAviso: "2026-12-15",
  confirmadoPorId: "30000000-0000-4000-8000-000000000001",
  confirmadoEm: new Date("2026-12-10T14:00:00Z"),
};

// The document passes the first check, then another request changes it
// before the conditional update, which then touches no row.
function repositoryWhereTheDocumentBecomes(situacao: string) {
  const findUnique = vi
    .fn()
    .mockResolvedValueOnce({
      tipo: "CONTRATO",
      situacao: "AGUARDANDO_CONFIRMACAO",
    })
    .mockResolvedValueOnce({ tipo: "CONTRATO", situacao });
  const transaction = {
    contrato: { create: vi.fn().mockResolvedValue({}) },
    documento: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
  return new PrismaContractsRepository({
    documento: { findUnique },
    $transaction: vi.fn((work: (tx: typeof transaction) => unknown) =>
      work(transaction),
    ),
  } as unknown as Database);
}

describe("Prisma contracts repository", () => {
  it.each([
    ["discarded", "DESCARTADO", "DOCUMENTO_INVALIDO"],
    ["confirmed", "CONFIRMADO", "DOCUMENTO_JA_CONFIRMADO"],
    // The update lost to a change that is no longer visible: still a conflict.
    ["read unchanged", "AGUARDANDO_CONFIRMACAO", "DOCUMENTO_JA_CONFIRMADO"],
  ])(
    "answers a document %s (%s) during the save with %s",
    async (_label, situacao, codigo) => {
      const repository = repositoryWhereTheDocumentBecomes(situacao);

      await expect(repository.create(input)).rejects.toEqual(
        new ContractCreateError(codigo as ContractCreateError["codigo"]),
      );
    },
  );
});
