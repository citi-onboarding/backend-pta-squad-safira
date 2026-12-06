import type { Database } from "../../shared/database/create-database.js";
import { Prisma } from "../../shared/database/generated/client.js";
import { ContractCreateError } from "./contracts.service.js";
import type {
  ContractRecord,
  ContractsRepository,
  CreateContract,
} from "./contracts.service.js";

const contractFields = {
  id: true,
  numero: true,
  cliente: { select: { id: true, codigoErp: true, razaoSocial: true } },
  inicio: true,
  fim: true,
  avisoPrevioDias: true,
  renovacaoAutomatica: true,
  temAditivo: true,
  dataLimiteAviso: true,
  avisoTratadoEm: true,
  prazoPagamentoDias: true,
  volumeMinimoCentavos: true,
  arquivo: true,
  documentoId: true,
  criadoEm: true,
} as const satisfies Prisma.ContratoSelect;

type ContractRow = Prisma.ContratoGetPayload<{ select: typeof contractFields }>;

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toUtcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function toRecord(row: ContractRow): ContractRecord {
  return {
    ...row,
    inicio: toDateOnly(row.inicio),
    fim: toDateOnly(row.fim),
    dataLimiteAviso: toDateOnly(row.dataLimiteAviso),
  };
}

export class PrismaContractsRepository implements ContractsRepository {
  constructor(private readonly database: Database) {}

  async list(): Promise<ContractRecord[]> {
    const rows = await this.database.contrato.findMany({
      select: contractFields,
    });
    return rows.map(toRecord);
  }

  async findById(id: string): Promise<ContractRecord | null> {
    const row = await this.database.contrato.findUnique({
      where: { id },
      select: contractFields,
    });
    return row ? toRecord(row) : null;
  }

  async create(
    input: CreateContract & { dataLimiteAviso: string },
  ): Promise<ContractRecord> {
    try {
      const row = await this.database.contrato.create({
        select: contractFields,
        data: {
          ...input,
          inicio: toUtcDate(input.inicio),
          fim: toUtcDate(input.fim),
          dataLimiteAviso: toUtcDate(input.dataLimiteAviso),
          prazoPagamentoDias: input.prazoPagamentoDias ?? null,
          volumeMinimoCentavos: input.volumeMinimoCentavos ?? null,
          documentoId: input.documentoId ?? null,
        },
      });
      return toRecord(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") {
          throw new ContractCreateError("CONTRATO_JA_CADASTRADO");
        }
        if (error.code === "P2003") {
          await this.checkReferences(input);
        }
      }
      throw error;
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
    if (documentoId !== undefined) {
      const document = await this.database.documento.findUnique({
        where: { id: documentoId },
        select: { id: true },
      });
      if (!document) {
        throw new ContractCreateError("DOCUMENTO_NAO_ENCONTRADO");
      }
    }
  }
}
