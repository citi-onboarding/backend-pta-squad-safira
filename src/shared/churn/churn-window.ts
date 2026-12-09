// Question 18 (Fernanda, 2026-12-08): construction companies buy per site, so
// they get 180 days without buying before the alert; every other segment, 90.
const DIAS_CLIENTE_REGULAR = 90;
const DIAS_CONSTRUTORA = 180;

// "Construtora", "Construtora Civil", "Construção", as the ERP writes them.
const SEGMENTO_CONSTRUTORA = /^constru/iu;

/**
 * Days without a billed purchase after which a client of this segment counts
 * as lost: the churn label of the dataset and the alert of the weekly risk.
 */
export function diasSemComprarParaAlerta(segmento: string): number {
  return SEGMENTO_CONSTRUTORA.test(segmento.trim())
    ? DIAS_CONSTRUTORA
    : DIAS_CLIENTE_REGULAR;
}
