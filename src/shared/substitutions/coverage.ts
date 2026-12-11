import type { Papel } from "../database/generated/enums.js";

/** Why a substitution gives no coverage, in the order of precedence. */
export const NO_COVERAGE_REASONS = [
  "VENDEDOR_INATIVO",
  "VENDEDOR_SEM_CODIGO",
  "VENDEDOR_NAO_E_VENDEDOR",
  "SUBSTITUTO_INATIVO",
  "SUBSTITUTO_NAO_E_VENDEDOR",
] as const;

export type NoCoverageReason = (typeof NO_COVERAGE_REASONS)[number];

export interface CoveragePerson {
  papel: Papel;
  ativo: boolean;
  codigoVendedor: string | null;
}

/** Null when the substitute covers the portfolio of the salesperson. */
export function noCoverageReason(
  _vendedor: CoveragePerson,
  _substituto: Pick<CoveragePerson, "papel" | "ativo">,
): NoCoverageReason | null {
  throw new Error("Not implemented");
}
