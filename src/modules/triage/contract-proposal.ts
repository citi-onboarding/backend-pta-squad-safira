import { calcularDataLimiteAviso } from "../../shared/contracts/notice-deadline.js";
import { brazilianDate } from "./customer-identification.js";
import { normalizarPrazoPagamento } from "./payment-term.js";
import { calcularFimDaVigencia } from "./term-end.js";
import type { PropostaContrato, TriageResult } from "./triage.schemas.js";

export type ContractProposal = NonNullable<TriageResult["contrato"]>;
type ContractAlert = ContractProposal["alertas"][number];

export interface ContractProposalInput {
  proposta: PropostaContrato;
  cliente: ContractProposal["cliente"];
  /** Whether a contract with this number is already registered, read now. */
  numeroJaCadastrado: boolean;
  /** Today's business date in Recife, as YYYY-MM-DD. */
  today: string;
}

// The model does not read the lead time; the manager may raise it (question 19).
const ANTECEDENCIA_AVISO_DIAS = 30;

function fimDoContrato({
  fim,
  data_base_vigencia,
  vigencia_meses,
}: PropostaContrato) {
  if (fim !== null) return { fim, fimCalculadoPelaVigencia: false };
  // The proposal schema refuses a contract without an end, a base date, or a
  // duration, so this only guards the types.
  if (data_base_vigencia === null || vigencia_meses === null) {
    throw new RangeError("A contract without an end needs its duration.");
  }
  return {
    fim: calcularFimDaVigencia(data_base_vigencia, vigencia_meses),
    fimCalculadoPelaVigencia: true,
  };
}

/**
 * IA-04: the contract proposal for review. Every date and the payment term in
 * days come from code (RN-11, RN-19); the alerts come from current data, so
 * they are recomputed on every read.
 */
export function buildContractProposal({
  proposta,
  cliente,
  numeroJaCadastrado,
  today,
}: ContractProposalInput): ContractProposal {
  const { fim, fimCalculadoPelaVigencia } = fimDoContrato(proposta);
  const prazo = normalizarPrazoPagamento(proposta.prazo_pagamento);

  const alertas: ContractAlert[] = [];
  if (numeroJaCadastrado) {
    alertas.push({
      categoria: "CONTRATO_JA_CADASTRADO",
      detalhe: `Já existe um contrato com o número ${proposta.numero}.`,
    });
  }
  if (fim < today) {
    alertas.push({
      categoria: "CONTRATO_LIDO_JA_TERMINOU",
      detalhe: `A vigência deste contrato terminou em ${brazilianDate(fim)}.`,
    });
  }
  if (prazo.aConferir) {
    alertas.push({
      categoria: "PRAZO_DE_PAGAMENTO_A_CONFERIR",
      detalhe: `Confira o prazo de pagamento: o contrato diz "${proposta.prazo_pagamento ?? ""}".`,
    });
  }

  return {
    numero: proposta.numero,
    cliente,
    inicio: proposta.inicio,
    fim,
    fimCalculadoPelaVigencia,
    avisoPrevioDias: proposta.aviso_previo_dias,
    renovacaoAutomatica: proposta.renovacao_automatica,
    prazoPagamentoDias: prazo.dias,
    prazoPagamentoNoDocumento: proposta.prazo_pagamento,
    volumeMinimoCentavos: proposta.volume_minimo_mensal_centavos,
    temAditivo: proposta.tem_aditivo,
    antecedenciaAvisoDias: ANTECEDENCIA_AVISO_DIAS,
    dataLimiteAviso: calcularDataLimiteAviso(fim, proposta.aviso_previo_dias),
    trechos: {
      fim: proposta.trechos.fim,
      avisoPrevio: proposta.trechos.aviso_previo,
      renovacao: proposta.trechos.renovacao,
      prazoPagamento: proposta.trechos.prazo_pagamento,
      volumeMinimo: proposta.trechos.volume_minimo,
    },
    alertas,
  };
}
