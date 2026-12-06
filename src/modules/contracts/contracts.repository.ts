import type { Database } from "../../shared/database/create-database.js";
import type {
  ContractRecord,
  ContractsRepository,
  CreateContract,
} from "./contracts.service.js";

export class PrismaContractsRepository implements ContractsRepository {
  constructor(private readonly database: Database) {}

  list(): Promise<ContractRecord[]> {
    throw new Error("Not implemented");
  }

  findById(_id: string): Promise<ContractRecord | null> {
    throw new Error("Not implemented");
  }

  create(
    _input: CreateContract & { dataLimiteAviso: string },
  ): Promise<ContractRecord> {
    throw new Error("Not implemented");
  }
}
