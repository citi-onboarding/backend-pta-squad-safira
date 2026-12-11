import type { z } from "zod";

import type {
  contractListItemSchema,
  contractStatusSchema,
} from "../../shared/contracts/contract-list-item.schemas.js";
import { calcularDataLimiteAviso } from "../../shared/contracts/notice-deadline.js";
import {
  businessDate,
  daysBetween,
} from "../../shared/credit/business-date.js";
import { HttpProblem } from "../../shared/http/problem.js";
import { ContractCreateError } from "./contracts.errors.js";
import {
  CONTRACT_NOTICE_PROBLEM_TYPES,
  CONTRACT_PROBLEM_TYPES,
} from "./contracts.schemas.js";
import type {
  contractDetailSchema,
  contractListSchema,
  contractsQuerySchema,
  createContractBodySchema,
  ContractNoticeProblemCode,
  ContractProblemCode,
} from "./contracts.schemas.js";

interface NoticeStatus {
  situacao: z.infer<typeof contractStatusSchema>;
  diasAteDataLimite: number;
}

type ContractList = z.infer<typeof contractListSchema>;
type ContractListItem = z.infer<typeof contractListItemSchema>;
type ContractDetail = z.infer<typeof contractDetailSchema>;
type ContractsQuery = z.infer<typeof contractsQuerySchema>;
export type CreateContract = z.infer<typeof createContractBodySchema>;

export type ContractRecord = Omit<
  ContractDetail,
  keyof NoticeStatus | "avisoTratadoEm" | "criadoEm"
> & {
  avisoTratadoEm: Date | null;
  criadoEm: Date;
};

/** A contract to store, with its computed deadline and who confirms its document, and when. */
export type NewContract = CreateContract & {
  dataLimiteAviso: string;
  confirmadoPorId: string;
  confirmadoEm: Date;
};

/** Who handled a contract notice, and when (E03). */
export interface NoticeHandling {
  avisoTratadoPorId: string;
  avisoTratadoEm: Date;
}

export interface ContractsRepository {
  list(): Promise<ContractRecord[]>;
  findById(id: string): Promise<ContractRecord | null>;
  create(input: NewContract): Promise<ContractRecord>;
  /** Stores the handling only if the notice is still unhandled; null otherwise. */
  markNoticeHandled(
    id: string,
    handling: NoticeHandling,
  ): Promise<ContractRecord | null>;
}

const createProblems = {
  CONTRATO_JA_CADASTRADO: {
    status: 409,
    title: "Conflict",
    detail: "A contract with this number is already registered.",
  },
  CLIENTE_NAO_ENCONTRADO: {
    status: 422,
    title: "Unprocessable Entity",
    detail: "The referenced client was not found.",
  },
  DOCUMENTO_NAO_ENCONTRADO: {
    status: 422,
    title: "Unprocessable Entity",
    detail: "The referenced document was not found.",
  },
  DOCUMENTO_JA_CONFIRMADO: {
    status: 409,
    title: "Conflict",
    detail: "The referenced document is already confirmed.",
  },
  DOCUMENTO_INVALIDO: {
    status: 422,
    title: "Unprocessable Entity",
    detail: "The referenced document is not a contract awaiting confirmation.",
  },
} satisfies Record<
  ContractProblemCode,
  { status: number; title: string; detail: string }
>;

const noticeProblems = {
  AVISO_JA_TRATADO: "The notice of this contract is already handled.",
  CONTRATO_SEM_AVISO: "The contract has no notice to handle.",
} satisfies Record<ContractNoticeProblemCode, string>;

function noticeProblem(codigo: ContractNoticeProblemCode): HttpProblem {
  return new HttpProblem(
    409,
    "Conflict",
    noticeProblems[codigo],
    CONTRACT_NOTICE_PROBLEM_TYPES[codigo],
    { codigo },
  );
}

const summaryKeyByStatus = {
  EM_DIA: "emDia",
  AVISAR: "avisar",
  PRAZO_DE_AVISO_VENCIDO: "prazoDeAvisoVencido",
  VENCIDO: "vencido",
} as const;

export function getNoticeStatus(
  {
    fim,
    dataLimiteAviso,
    antecedenciaAvisoDias,
  }: Pick<ContractRecord, "fim" | "dataLimiteAviso" | "antecedenciaAvisoDias">,
  today: string,
): NoticeStatus {
  const diasAteDataLimite = daysBetween(today, dataLimiteAviso);
  if (fim < today) {
    return { situacao: "VENCIDO", diasAteDataLimite };
  }
  if (dataLimiteAviso < today) {
    return { situacao: "PRAZO_DE_AVISO_VENCIDO", diasAteDataLimite };
  }
  if (diasAteDataLimite <= antecedenciaAvisoDias) {
    return { situacao: "AVISAR", diasAteDataLimite };
  }
  return { situacao: "EM_DIA", diasAteDataLimite };
}

function toListItem(record: ContractRecord, today: string): ContractListItem {
  return {
    id: record.id,
    numero: record.numero,
    cliente: record.cliente,
    inicio: record.inicio,
    fim: record.fim,
    avisoPrevioDias: record.avisoPrevioDias,
    antecedenciaAvisoDias: record.antecedenciaAvisoDias,
    renovacaoAutomatica: record.renovacaoAutomatica,
    temAditivo: record.temAditivo,
    dataLimiteAviso: record.dataLimiteAviso,
    ...getNoticeStatus(record, today),
    avisoTratadoEm: record.avisoTratadoEm?.toISOString() ?? null,
    avisoTratadoPorNome: record.avisoTratadoPorNome,
  };
}

function toDetail(record: ContractRecord, today: string): ContractDetail {
  return {
    ...toListItem(record, today),
    prazoPagamentoDias: record.prazoPagamentoDias,
    volumeMinimoCentavos: record.volumeMinimoCentavos,
    arquivo: record.arquivo,
    documentoId: record.documentoId,
    criadoEm: record.criadoEm.toISOString(),
  };
}

export class ContractsService {
  constructor(
    private readonly repository: ContractsRepository,
    private readonly now: () => Date,
  ) {}

  async list(query: ContractsQuery): Promise<ContractList> {
    const today = businessDate(this.now());
    const records = await this.repository.list();
    const resumo = { emDia: 0, avisar: 0, prazoDeAvisoVencido: 0, vencido: 0 };
    const contratos: ContractListItem[] = [];

    for (const record of records) {
      const item = toListItem(record, today);
      resumo[summaryKeyByStatus[item.situacao]] += 1;
      if (
        (query.situacao === undefined || query.situacao === item.situacao) &&
        (query.clienteId === undefined || query.clienteId === item.cliente.id)
      ) {
        contratos.push(item);
      }
    }

    contratos.sort(
      (a, b) =>
        a.dataLimiteAviso.localeCompare(b.dataLimiteAviso) ||
        a.numero.localeCompare(b.numero),
    );
    return { contratos, resumo };
  }

  async getById(id: string): Promise<ContractDetail> {
    const today = businessDate(this.now());
    const record = await this.repository.findById(id);
    if (!record) {
      throw new HttpProblem(404, "Not Found", "Contract not found.");
    }
    return toDetail(record, today);
  }

  /** `gerenteId` is the signed-in manager, who confirms the document (IA-04). */
  async create(
    input: CreateContract,
    gerenteId: string,
  ): Promise<ContractDetail> {
    const now = this.now();
    const today = businessDate(now);
    const dataLimiteAviso = calcularDataLimiteAviso(
      input.fim,
      input.avisoPrevioDias,
    );
    try {
      const record = await this.repository.create({
        ...input,
        dataLimiteAviso,
        confirmadoPorId: gerenteId,
        confirmadoEm: now,
      });
      return toDetail(record, today);
    } catch (error) {
      if (error instanceof ContractCreateError) {
        const { codigo } = error;
        const { status, title, detail } = createProblems[codigo];
        throw new HttpProblem(
          status,
          title,
          detail,
          CONTRACT_PROBLEM_TYPES[codigo],
          {
            codigo,
          },
        );
      }
      throw error;
    }
  }

  /** E03: `gerenteId` is the signed-in manager who handled the notice. */
  async markNoticeHandled(
    id: string,
    gerenteId: string,
  ): Promise<ContractDetail> {
    const now = this.now();
    const today = businessDate(now);
    const record = await this.repository.findById(id);
    if (!record) {
      throw new HttpProblem(404, "Not Found", "Contract not found.");
    }
    if (record.avisoTratadoEm !== null) throw noticeProblem("AVISO_JA_TRATADO");
    const { situacao } = getNoticeStatus(record, today);
    if (situacao === "EM_DIA" || situacao === "VENCIDO") {
      throw noticeProblem("CONTRATO_SEM_AVISO");
    }
    const handled = await this.repository.markNoticeHandled(id, {
      avisoTratadoPorId: gerenteId,
      avisoTratadoEm: now,
    });
    // Another request handled it between the read and the update.
    if (!handled) throw noticeProblem("AVISO_JA_TRATADO");
    return toDetail(handled, today);
  }
}
