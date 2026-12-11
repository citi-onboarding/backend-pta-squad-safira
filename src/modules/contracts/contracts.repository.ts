import { toDateOnly, toUtcDate } from "../../shared/credit/business-date.js";
import type { Database } from "../../shared/database/create-database.js";
import { Prisma } from "../../shared/database/generated/client.js";
import { ContractCreateError } from "./contracts.errors.js";
import type {
  ContractRecord,
  ContractsRepository,
  CreateContract,
  NewContract,
  NoticeHandling,
} from "./contracts.service.js";

const contractFields = {
  id: true,
  numero: true,
  cliente: { select: { id: true, codigoErp: true, razaoSocial: true } },
  inicio: true,
  fim: true,
  avisoPrevioDias: true,
  antecedenciaAvisoDias: true,
  renovacaoAutomatica: true,
  temAditivo: true,
  dataLimiteAviso: true,
  avisoTratadoEm: true,
  avisoTratadoPor: { select: { nome: true } },
  prazoPagamentoDias: true,
  volumeMinimoCentavos: true,
  arquivo: true,
  documentoId: true,
  criadoEm: true,
} as const satisfies Prisma.ContratoSelect;

type ContractRow = Prisma.ContratoGetPayload<{ select: typeof contractFields }>;

function toRecord({ avisoTratadoPor, ...row }: ContractRow): ContractRecord {
  return {
    ...row,
    avisoTratadoPorNome: avisoTratadoPor?.nome ?? null,
    inicio: toDateOnly(row.inicio),
    fim: toDateOnly(row.fim),
    dataLimiteAviso: toDateOnly(row.dataLimiteAviso),
  };
}

// The conditional document update touched no row: another request changed
// the document between the check and the transaction.
class DocumentChangedDuringSave extends Error {
  constructor() {
    super("The document changed during the contract save.");
    this.name = "DocumentChangedDuringSave";
  }
}

export class PrismaContractsRepository implements ContractsRepository {
  constructor(private readonly database: Database) {}

  async list(): Promise<ContractRecord[]> {
    const rows = await this.database.contrato.findMany({
      select: contractFields,
    });
    return rows.map(toRecord);
  }

  async markNoticeHandled(
    id: string,
    handling: NoticeHandling,
  ): Promise<ContractRecord | null> {
    // Only an unhandled notice is stored, so a racing request touches no row.
    const { count } = await this.database.contrato.updateMany({
      where: { id, avisoTratadoEm: null },
      data: handling,
    });
    return count === 0 ? null : this.findById(id);
  }

  async findById(id: string): Promise<ContractRecord | null> {
    const row = await this.database.contrato.findUnique({
      where: { id },
      select: contractFields,
    });
    return row ? toRecord(row) : null;
  }

  async create({
    confirmadoPorId,
    confirmadoEm,
    ...input
  }: NewContract): Promise<ContractRecord> {
    const { documentoId } = input;
    if (documentoId !== undefined) await this.checkDocument(documentoId);
    try {
      // The contract and the document confirmation are stored together or not
      // at all (IA-04).
      return await this.database.$transaction(async (transaction) => {
        if (documentoId !== undefined) {
          // Conditional, so a save that lost a race confirms nothing. It runs
          // first: the same form sent twice waits on the document row and
          // answers about the document, not about the repeated number.
          const { count } = await transaction.documento.updateMany({
            where: {
              id: documentoId,
              tipo: "CONTRATO",
              situacao: "AGUARDANDO_CONFIRMACAO",
            },
            data: {
              situacao: "CONFIRMADO",
              confirmadoPorId,
              confirmadoEm,
            },
          });
          if (count === 0) throw new DocumentChangedDuringSave();
        }
        const row = await transaction.contrato.create({
          select: contractFields,
          data: {
            ...input,
            inicio: toUtcDate(input.inicio),
            fim: toUtcDate(input.fim),
            dataLimiteAviso: toUtcDate(input.dataLimiteAviso),
            prazoPagamentoDias: input.prazoPagamentoDias ?? null,
            volumeMinimoCentavos: input.volumeMinimoCentavos ?? null,
            documentoId: documentoId ?? null,
          },
        });
        return toRecord(row);
      });
    } catch (error) {
      if (error instanceof DocumentChangedDuringSave && documentoId) {
        // Rolled back. Read the document again to answer why it changed:
        // confirmed by another save, or discarded meanwhile.
        await this.checkDocument(documentoId);
        throw new ContractCreateError("DOCUMENTO_JA_CONFIRMADO");
      }
      if (error instanceof ContractCreateError) throw error;
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
        throw error;
      }
      if (error.code === "P2002") {
        throw new ContractCreateError("CONTRATO_JA_CADASTRADO");
      }
      if (error.code === "P2003") {
        await this.checkReferences(input);
      }
      throw error;
    }
  }

  // The design's order: missing, already confirmed, then another type or state.
  private async checkDocument(id: string) {
    const document = await this.database.documento.findUnique({
      where: { id },
      select: { tipo: true, situacao: true },
    });
    if (!document) {
      throw new ContractCreateError("DOCUMENTO_NAO_ENCONTRADO");
    }
    if (document.situacao === "CONFIRMADO") {
      throw new ContractCreateError("DOCUMENTO_JA_CONFIRMADO");
    }
    if (
      document.tipo !== "CONTRATO" ||
      document.situacao !== "AGUARDANDO_CONFIRMACAO"
    ) {
      throw new ContractCreateError("DOCUMENTO_INVALIDO");
    }
  }

  private async checkReferences({ clienteId, documentoId }: CreateContract) {
    const client = await this.database.cliente.findUnique({
      where: { id: clienteId },
      select: { id: true },
    });
    if (!client) {
      throw new ContractCreateError("CLIENTE_NAO_ENCONTRADO");
    }
    if (documentoId === undefined) {
      return;
    }
    const document = await this.database.documento.findUnique({
      where: { id: documentoId },
      select: { id: true },
    });
    if (!document) {
      throw new ContractCreateError("DOCUMENTO_NAO_ENCONTRADO");
    }
  }
}
