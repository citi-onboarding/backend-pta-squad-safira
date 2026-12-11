export interface PrazoPagamentoNormalizado {
  /** Days to pay, or null when the contract states none or it is unclear. */
  dias: number | null;
  /** True when the manager must check the printed term (IA-04). */
  aConferir: boolean;
}

const NUMBER = /\d+/g;
// One number of days, optionally with the number in words: "30 (trinta) dias".
const DAYS = /\b(\d+)\s*(?:\([^)]*\)\s*)?(?:dias|ddl|dd)\b/;
const CASH = /\ba vista\b/;
// Business days are not calendar days, so the manager checks them.
const BUSINESS_DAYS = /\buteis\b/;
const MAX_DIAS = 2_147_483_647;

function semAcentos(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * IA-04: the model returns the payment term as printed; code turns it into
 * days. Cash is 0 days, one whole number of days ("N dias", "N dd", "N ddl")
 * is that many days, and anything else (installments, a day of the month, no
 * number) is left for the manager to check.
 */
export function normalizarPrazoPagamento(
  texto: string | null,
): PrazoPagamentoNormalizado {
  if (texto === null) return { dias: null, aConferir: false };
  const normalizado = semAcentos(texto);
  const numeros = normalizado.match(NUMBER) ?? [];
  const avista = CASH.test(normalizado);
  if (avista && numeros.length === 0) return { dias: 0, aConferir: false };
  const emDias =
    !avista && numeros.length === 1 && !BUSINESS_DAYS.test(normalizado)
      ? DAYS.exec(normalizado)
      : null;
  const dias = emDias ? Number(emDias[1]) : null;
  // The contracts API stores the term as a PostgreSQL integer.
  if (dias !== null && dias <= MAX_DIAS) return { dias, aConferir: false };
  return { dias: null, aConferir: true };
}
