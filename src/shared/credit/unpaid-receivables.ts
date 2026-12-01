import type { Database } from "../database/create-database.js";
import type {
  CreditReceivable,
  UnbilledOrderCandidate,
} from "./available-credit.js";

// The database queries behind the available credit (BACK-07), in one place, so
// the client list, the client profile, and the order deduct exactly the same
// values. The customers and orders repositories call them with their Database.

export interface ClientReceivable extends CreditReceivable {
  clienteId: string;
}

export interface ClientUnbilledOrder extends UnbilledOrderCandidate {
  clienteId: string;
}

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** ERP receivables of the clients that are not paid (RN-01). */
export async function findUnpaidReceivables(
  database: Database,
  clienteIds: string[],
): Promise<ClientReceivable[]> {
  const receivables = await database.titulo.findMany({
    where: {
      clienteId: { in: clienteIds },
      status: { not: "PAGO" },
      origem: "ERP",
    },
    select: {
      clienteId: true,
      numero: true,
      parcela: true,
      valorCentavos: true,
      vencimento: true,
      status: true,
      origem: true,
    },
  });
  return receivables.map((receivable) => ({
    ...receivable,
    vencimento: toDateOnly(receivable.vencimento),
  }));
}

/** The clients' orders that may still use credit: being sent or sent. */
export function findUnbilledOrderCandidates(
  database: Database,
  clienteIds: string[],
): Promise<ClientUnbilledOrder[]> {
  return database.pedido.findMany({
    where: {
      clienteId: { in: clienteIds },
      status: { in: ["ENVIANDO", "ENVIADO_AO_ERP"] },
    },
    select: {
      id: true,
      clienteId: true,
      status: true,
      numeroErp: true,
      totalCentavos: true,
    },
  });
}

/**
 * ERP order numbers that the clients' receivables mention, whatever their
 * status or origin: a paid receivable still means the order was invoiced.
 */
export async function findInvoicedOrderNumbers(
  database: Database,
  clienteIds: string[],
): Promise<string[]> {
  const rows = await database.titulo.findMany({
    where: { clienteId: { in: clienteIds } },
    select: { pedidoErp: true },
    distinct: ["pedidoErp"],
  });
  return rows.map(({ pedidoErp }) => pedidoErp);
}
