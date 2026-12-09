import { toDateOnly } from "../credit/business-date.js";
import type { Database } from "../database/create-database.js";

export interface ContractTerm {
  fim: string;
}

export interface ContractTermReader {
  findContractTerms(customerId: string): Promise<ContractTerm[]>;
}

export async function readContractTerms(
  database: Database,
  customerId: string,
): Promise<ContractTerm[]> {
  const terms = await database.contrato.findMany({
    where: { clienteId: customerId },
    select: { fim: true },
  });
  return terms.map(({ fim }) => ({ fim: toDateOnly(fim) }));
}

export function expiredContractDate(
  terms: readonly ContractTerm[],
  today: string,
): string | null {
  let latestEnd: string | null = null;
  for (const { fim } of terms) {
    if (fim >= today) return null;
    if (latestEnd === null || fim > latestEnd) latestEnd = fim;
  }
  return latestEnd;
}
