import type { CreditReceivable } from "../credit/available-credit.js";
import type { ErpTitulo } from "./erp-client.schemas.js";

// Conversions of ERP receivables shared by the sync (BACK-04), which saves
// them, and the credit check (BACK-07), which only reads them, so the orders
// module never imports the sync module.

// The columns keep only a day (@db.Date): the day the ERP wrote, read before
// any offset, so "2026-03-15T22:00:00-03:00" stays 2026-03-15.
export function erpDay(value: string): Date {
  return new Date(value.slice(0, 10));
}

// "1/3", "01/03", and "1 de 3" all give 1 (the spreadsheet diagnosis found
// the last two forms); anything else has no installment number.
const PARCELA = /^\s*(\d+)\s*(?:\/|de)\s*\d+\s*$/i;

export function parseParcela(value: string): number | null {
  const match = PARCELA.exec(value);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/**
 * An ERP receivable as the credit rule reads it. A receivable whose
 * installment cannot be read keeps installment 0: its amount still uses
 * credit, and only the sync needs the installment to store it.
 */
export function toCreditReceivable(titulo: ErpTitulo): CreditReceivable {
  return {
    numero: String(titulo.numero),
    parcela: parseParcela(titulo.parcela) ?? 0,
    valorCentavos: titulo.valorCentavos,
    vencimento: titulo.vencimento.slice(0, 10),
    status: titulo.status,
    origem: "ERP",
  };
}
