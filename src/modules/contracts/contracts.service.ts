import type { z } from "zod";

import type {
  contractDetailSchema,
  contractListSchema,
  contractStatusSchema,
  contractsQuerySchema,
  createContractBodySchema,
} from "./contracts.schemas.js";

export const ANTECEDENCIA_AVISO_DIAS = 30;

interface NoticeStatus {
  situacao: z.infer<typeof contractStatusSchema>;
  diasAteDataLimite: number;
}

type ContractList = z.infer<typeof contractListSchema>;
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

export interface ContractsRepository {
  list(): Promise<ContractRecord[]>;
  findById(id: string): Promise<ContractRecord | null>;
  create(
    input: CreateContract & { dataLimiteAviso: string },
  ): Promise<ContractRecord>;
}

export function getNoticeStatus(
  _contract: Pick<ContractRecord, "fim" | "dataLimiteAviso">,
  _today: string,
): NoticeStatus {
  throw new Error("Not implemented");
}

export class ContractsService {
  constructor(
    private readonly repository: ContractsRepository,
    private readonly now: () => Date,
  ) {}

  list(_query: ContractsQuery): Promise<ContractList> {
    throw new Error("Not implemented");
  }

  getById(_id: string): Promise<ContractDetail> {
    throw new Error("Not implemented");
  }

  create(_input: CreateContract): Promise<ContractDetail> {
    throw new Error("Not implemented");
  }
}
