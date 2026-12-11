import {
  addBusinessDays,
  addDays,
  businessDate,
  toDateOnly,
} from "../../shared/credit/business-date.js";
import type { FaixaRisco } from "../../shared/database/generated/enums.js";
import { HttpProblem } from "../../shared/http/problem.js";
import { clientPortfolioFilter } from "../../shared/http/require-role.js";
import type { SessionUser } from "../../shared/http/require-role.js";
import type {
  ChurnRiskList,
  ChurnRiskListItem,
  ChurnRiskListQuery,
  RecordContactBody,
} from "./risk.schemas.js";

/**
 * Question 20 (Sérgio, 2026-12-08): try to contact a high-risk client within
 * two business days of the alert, the client's entry in the high band.
 */
export const PRAZO_CONTATO_DIAS_UTEIS = 2;

export type ContactInput = RecordContactBody;

/** Days of the revenue window, both edges included (RN-17, RN-18). */
const FATURAMENTO_JANELA_DIAS = 365;

export const CHURN_RISK_CONTACT_PROBLEM_TYPE =
  "https://distrilux.dev/problems/churn-risk-contact";

/**
 * One risk of the given calculation, of an ATIVO client in the ALTO or MEDIO
 * band, joined with the client's receivables, latest contact, and ALTO run.
 */
export interface ChurnRiskRecord {
  riscoId: string;
  calculadoEm: Date;
  probabilidade: number;
  faixa: "ALTO" | "MEDIO";
  motivoPrincipal: string;
  cliente: {
    id: string;
    codigoErp: string;
    razaoSocial: string;
    segmento: string;
  };
  codigoVendedor: string;
  /** Latest issue date of the client's receivables, of any origin, as in the profile. */
  ultimaCompraEm: Date | null;
  /** Receivables issued within the window of the criteria. */
  faturamento12MesesCentavos: number;
  /** The client's most recent contact, from any calculation. */
  contato: {
    em: Date;
    porNome: string;
    resultado: ContactInput["resultado"] | null;
    proximaAcao: string | null;
  } | null;
  /** Oldest calculation of the client's current run in ALTO; null in MEDIO. */
  inicioSequenciaAltoEm: Date | null;
}

/** Calendar dates (YYYY-MM-DD) of the revenue window, both included. */
export interface RevenueWindow {
  faturamentoDesde: string;
  faturamentoAte: string;
}

export interface ChurnRiskListCriteria extends RevenueWindow {
  calculadoEm: Date;
  codigosVendedor?: string[];
}

export interface ChurnRiskItemCriteria extends RevenueWindow {
  riscoId: string;
}

export interface RiskForContact {
  riscoId: string;
  clienteId: string;
  calculadoEm: Date;
  faixa: FaixaRisco;
  codigoVendedor: string;
  clienteAtivo: boolean;
  contatoRegistrado: boolean;
}

export interface ChurnRiskRepository {
  latestCalculationAt(): Promise<Date | null>;
  listLatest(criteria: ChurnRiskListCriteria): Promise<ChurnRiskRecord[]>;
  /** One ALTO or MEDIO risk by its id, whatever the client's status. */
  findListItem(
    criteria: ChurnRiskItemCriteria,
  ): Promise<ChurnRiskRecord | null>;
  findSalespersonNames(codes: string[]): Promise<Map<string, string>>;
  findRiskForContact(riscoId: string): Promise<RiskForContact | null>;
  /**
   * Writes the contact only while the risk is an item of the list of
   * `calculadoEm` and has no contact, in one statement; false otherwise.
   */
  recordContact(
    riscoId: string,
    userId: string,
    at: Date,
    calculadoEm: Date,
    contato: ContactInput,
  ): Promise<boolean>;
}

const collator = new Intl.Collator("pt-BR");

function compareRecords(a: ChurnRiskRecord, b: ChurnRiskRecord): number {
  if (a.faixa !== b.faixa) {
    return a.faixa === "ALTO" ? -1 : 1;
  }
  return (
    b.probabilidade - a.probabilidade ||
    collator.compare(a.cliente.razaoSocial, b.cliente.razaoSocial) ||
    (a.cliente.id < b.cliente.id ? -1 : a.cliente.id > b.cliente.id ? 1 : 0)
  );
}

function forbidden(detail: string): HttpProblem {
  return new HttpProblem(403, "Forbidden", detail);
}

function contactConflict(
  codigo: "CONTATO_JA_REGISTRADO" | "RISCO_DESATUALIZADO",
  detail: string,
): HttpProblem {
  return new HttpProblem(
    409,
    "Conflict",
    detail,
    CHURN_RISK_CONTACT_PROBLEM_TYPE,
    { codigo },
  );
}

function riskNotFound(): HttpProblem {
  return new HttpProblem(404, "Not Found", "Churn risk not found.");
}

function staleRisk(): HttpProblem {
  return contactConflict(
    "RISCO_DESATUALIZADO",
    "The risk is not an item of the current list.",
  );
}

function contactAlreadyRecorded(): HttpProblem {
  return contactConflict(
    "CONTATO_JA_REGISTRADO",
    "The risk already has a recorded contact.",
  );
}

export class ChurnRiskService {
  constructor(
    private readonly repository: ChurnRiskRepository,
    private readonly now: () => Date,
  ) {}

  async list(
    user: SessionUser,
    query: ChurnRiskListQuery,
  ): Promise<ChurnRiskList> {
    const portfolio = clientPortfolioFilter(user);
    if (portfolio === null) {
      throw forbidden("Your role does not see churn risks.");
    }
    const vendedor = query.vendedor === "" ? undefined : query.vendedor;
    const segmento = query.segmento === "" ? undefined : query.segmento;
    // RN-08: a salesperson's portfolio comes from the session only.
    if (user.papel === "VENDEDOR" && vendedor !== undefined) {
      throw forbidden("A salesperson cannot filter by salesperson.");
    }

    const calculadoEm = await this.repository.latestCalculationAt();
    if (calculadoEm === null) {
      return { calculadoEm: null, segmentos: [], vendedores: [], itens: [] };
    }

    const today = businessDate(this.now());
    const records = await this.repository.listLatest({
      calculadoEm,
      ...this.revenueWindow(today),
      ...portfolio,
    });
    const names = await this.repository.findSalespersonNames([
      ...new Set(records.map((row) => row.codigoVendedor)),
    ]);

    // The choices come before the filters, so a chosen filter does not empty
    // the other one.
    const segmentos = [
      ...new Set(records.map((row) => row.cliente.segmento)),
    ].sort(collator.compare);
    const vendedores = [...new Set(records.map((row) => row.codigoVendedor))]
      .sort(collator.compare)
      .map((codigoVendedor) => ({
        codigoVendedor,
        nome: names.get(codigoVendedor) ?? null,
      }));
    const itens = records
      .filter(
        (row) =>
          (vendedor === undefined || row.codigoVendedor === vendedor) &&
          (segmento === undefined || row.cliente.segmento === segmento),
      )
      .sort(compareRecords)
      .map((row) => this.toItem(row, names, today));

    return {
      calculadoEm: calculadoEm.toISOString(),
      segmentos,
      vendedores,
      itens,
    };
  }

  async recordContact(
    user: SessionUser,
    riscoId: string,
    contato: ContactInput,
  ): Promise<ChurnRiskListItem> {
    const calculadoEm = await this.ensureContactAllowed(user, riscoId);

    const at = this.now();
    const written = await this.repository.recordContact(
      riscoId,
      user.id,
      at,
      calculadoEm,
      contato,
    );
    if (!written) {
      // Another click, a recalculation, or a status change came first: read
      // the risk again to answer the right code.
      await this.ensureContactAllowed(user, riscoId);
      throw contactAlreadyRecorded();
    }

    const today = businessDate(at);
    const record = await this.repository.findListItem({
      riscoId,
      ...this.revenueWindow(today),
    });
    if (record === null) {
      throw riskNotFound();
    }
    const names = await this.repository.findSalespersonNames([
      record.codigoVendedor,
    ]);
    return this.toItem(record, names, today);
  }

  /**
   * The latest calculation time, when the risk is a list item without contact
   * in the user's portfolio (question 20: the salesperson records it too).
   */
  private async ensureContactAllowed(
    user: SessionUser,
    riscoId: string,
  ): Promise<Date> {
    const portfolio = clientPortfolioFilter(user);
    if (portfolio === null) {
      throw forbidden("Your role does not record contacts.");
    }
    const [risk, calculadoEm] = await Promise.all([
      this.repository.findRiskForContact(riscoId),
      this.repository.latestCalculationAt(),
    ]);
    // RN-08: a client of another portfolio does not exist for the salesperson.
    if (
      risk === null ||
      calculadoEm === null ||
      (portfolio.codigosVendedor !== undefined &&
        !portfolio.codigosVendedor.includes(risk.codigoVendedor))
    ) {
      throw riskNotFound();
    }
    // In the latest calculation, so no row of the client is newer.
    const isListItem =
      risk.calculadoEm.getTime() === calculadoEm.getTime() &&
      risk.faixa !== "BAIXO" &&
      risk.clienteAtivo;
    if (!isListItem) {
      throw staleRisk();
    }
    if (risk.contatoRegistrado) {
      throw contactAlreadyRecorded();
    }
    return calculadoEm;
  }

  private revenueWindow(today: string): RevenueWindow {
    return {
      faturamentoDesde: addDays(today, -FATURAMENTO_JANELA_DIAS),
      faturamentoAte: today,
    };
  }

  private toItem(
    row: ChurnRiskRecord,
    names: Map<string, string>,
    today: string,
  ): ChurnRiskListItem {
    const runStart = row.faixa === "ALTO" ? row.inicioSequenciaAltoEm : null;
    const prazoContato =
      runStart === null
        ? null
        : addBusinessDays(businessDate(runStart), PRAZO_CONTATO_DIAS_UTEIS);
    const contactedInRun =
      runStart !== null &&
      row.contato !== null &&
      row.contato.em.getTime() >= runStart.getTime();

    return {
      riscoId: row.riscoId,
      cliente: row.cliente,
      codigoVendedor: row.codigoVendedor,
      vendedorNome: names.get(row.codigoVendedor) ?? null,
      faixa: row.faixa,
      motivoPrincipal: row.motivoPrincipal,
      calculadoEm: row.calculadoEm.toISOString(),
      ultimaCompraEm:
        row.ultimaCompraEm === null ? null : toDateOnly(row.ultimaCompraEm),
      faturamento12MesesCentavos: row.faturamento12MesesCentavos,
      contato:
        row.contato === null
          ? null
          : { ...row.contato, em: row.contato.em.toISOString() },
      prazoContato,
      contatoAtrasado:
        prazoContato !== null && today > prazoContato && !contactedInRun,
    };
  }
}
