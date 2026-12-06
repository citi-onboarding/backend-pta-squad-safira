// A term made only of digits and CNPJ punctuation is also a CNPJ search.
// Terms with letters, such as the code C0001, are not: their digits would
// match almost every CNPJ branch number (0001).
const CNPJ_TERM = /^[\d./\-\s]+$/;
const MINIMUM_CNPJ_DIGITS = 3;

/**
 * The CNPJ digits to search for in a user's search term, or undefined when
 * the term is not a CNPJ search. The database stores the CNPJ as digits only.
 */
export function cnpjSearchDigits(term: string): string | undefined {
  if (!CNPJ_TERM.test(term)) {
    return undefined;
  }
  const digits = term.replace(/\D/g, "");
  return digits.length >= MINIMUM_CNPJ_DIGITS ? digits : undefined;
}
