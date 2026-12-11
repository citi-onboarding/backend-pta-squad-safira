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

/**
 * The one rule of who covers whom, shared by the session and the list of
 * substitutions. Null when the substitute covers the salesperson's portfolio.
 * A substitute needs no code of their own.
 */
export function noCoverageReason(
  vendedor: CoveragePerson,
  substituto: Pick<CoveragePerson, "papel" | "ativo">,
): NoCoverageReason | null {
  if (!vendedor.ativo) return "VENDEDOR_INATIVO";
  if (vendedor.codigoVendedor === null) return "VENDEDOR_SEM_CODIGO";
  if (vendedor.papel !== "VENDEDOR") return "VENDEDOR_NAO_E_VENDEDOR";
  if (!substituto.ativo) return "SUBSTITUTO_INATIVO";
  if (substituto.papel !== "VENDEDOR") return "SUBSTITUTO_NAO_E_VENDEDOR";
  return null;
}
