import type {
  OrigemTitulo,
  StatusPedido,
  StatusTitulo,
} from "../database/generated/enums.js";
import { daysBetween } from "./business-date.js";

export interface CreditReceivable {
  numero: string;
  parcela: number;
  valorCentavos: number;
  /** Due date, YYYY-MM-DD. */
  vencimento: string;
  status: StatusTitulo;
  origem: OrigemTitulo;
}

export interface CreditPosition {
  limiteCreditoCentavos: number;
  emAbertoCentavos: number;
  vencidoCentavos: number;
  /** Sent and not invoiced orders, plus orders being sent (BACK-07). */
  pedidosNaoFaturadosCentavos: number;
  limiteDisponivelCentavos: number;
}

export interface OverdueReceivable {
  numero: string;
  parcela: number;
  valorCentavos: number;
  vencimento: string;
  diasEmAtraso: number;
}

/** A portal order that may still use credit (BACK-07). */
export interface UnbilledOrderCandidate {
  id: string;
  status: StatusPedido;
  numeroErp: string | null;
  totalCentavos: number;
}

interface AvailableCreditInput {
  limiteCreditoCentavos: number;
  titulos: CreditReceivable[];
  /** From `somarPedidosNaoFaturados`. */
  pedidosNaoFaturadosCentavos: number;
  /** Today, YYYY-MM-DD, in America/Recife. */
  hoje: string;
}

// Only unpaid ERP receivables use credit (RN-01: "conforme o ERP").
// Receivables loaded from the old spreadsheet never count.
function usesCredit(titulo: CreditReceivable): boolean {
  return titulo.origem === "ERP" && titulo.status !== "PAGO";
}

// The due date, not the ERP status, decides whether a receivable is overdue:
// between two syncs, one that fell due yesterday may still say EM_ABERTO.
function isOverdue(titulo: CreditReceivable, hoje: string): boolean {
  return titulo.vencimento < hoje;
}

/**
 * Available credit (RN-01) = credit limit − open − overdue − unbilled orders,
 * in cents (RN-13). Deducting the unbilled orders is a deviation from RN-01
 * approved by the PM on 2026-11-30 (BACK-07). The result may be negative.
 */
export function calcularLimiteDisponivel({
  limiteCreditoCentavos,
  titulos,
  pedidosNaoFaturadosCentavos,
  hoje,
}: AvailableCreditInput): CreditPosition {
  let emAbertoCentavos = 0;
  let vencidoCentavos = 0;

  for (const titulo of titulos.filter(usesCredit)) {
    if (isOverdue(titulo, hoje)) {
      vencidoCentavos += titulo.valorCentavos;
    } else {
      emAbertoCentavos += titulo.valorCentavos;
    }
  }

  return {
    limiteCreditoCentavos,
    emAbertoCentavos,
    vencidoCentavos,
    pedidosNaoFaturadosCentavos,
    limiteDisponivelCentavos:
      limiteCreditoCentavos -
      emAbertoCentavos -
      vencidoCentavos -
      pedidosNaoFaturadosCentavos,
  };
}

/**
 * Unpaid ERP receivables due before today, oldest first, then by number and
 * installment so the order is the same on every request.
 */
export function listOverdueReceivables(
  titulos: CreditReceivable[],
  hoje: string,
): OverdueReceivable[] {
  return titulos
    .filter((titulo) => usesCredit(titulo) && isOverdue(titulo, hoje))
    .sort(
      (first, second) =>
        first.vencimento.localeCompare(second.vencimento) ||
        first.numero.localeCompare(second.numero) ||
        first.parcela - second.parcela,
    )
    .map(({ numero, parcela, valorCentavos, vencimento }) => ({
      numero,
      parcela,
      valorCentavos,
      vencimento,
      diasEmAtraso: daysBetween(vencimento, hoje),
    }));
}

interface UnbilledOrdersInput {
  pedidos: UnbilledOrderCandidate[];
  /** ERP order numbers that some receivable of the client mentions. */
  pedidosFaturados: Iterable<string>;
  /** The order being checked, which must not deduct itself. */
  ignorarPedidoId?: string | undefined;
}

/**
 * Orders sent to the ERP that no receivable mentions yet, plus orders being
 * sent (BACK-07). An order counts as invoiced when any receivable mentions its
 * ERP number, paid or not: its amount is then a receivable, never counted twice.
 */
export function somarPedidosNaoFaturados({
  pedidos,
  pedidosFaturados,
  ignorarPedidoId,
}: UnbilledOrdersInput): number {
  const faturados = new Set(pedidosFaturados);
  return pedidos
    .filter(
      (pedido) =>
        pedido.id !== ignorarPedidoId &&
        (pedido.status === "ENVIANDO" ||
          (pedido.status === "ENVIADO_AO_ERP" &&
            (pedido.numeroErp === null || !faturados.has(pedido.numeroErp)))),
    )
    .reduce((total, pedido) => total + pedido.totalCentavos, 0);
}
