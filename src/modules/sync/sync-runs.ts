import { z } from "../../shared/http/openapi-zod.js";
import type { ResultadoRegistro } from "../../shared/database/generated/enums.js";
import type {
  CyclePage,
  ModoCarga,
  RunRecord,
  SyncRunItem,
  SyncType,
} from "./sync.service.js";

// Texts of the run list (GET /sync/registros), in Portuguese as the prototype
// shows them. Built only from the stored rows, so BACK-03 rows work too.

/** Worse results rank higher; the status and the run list use the same order. */
export const RESULT_SEVERITY: Record<ResultadoRegistro, number> = {
  SUCESSO: 0,
  PARCIAL: 1,
  EM_ANDAMENTO: 2,
  FALHA: 3,
};

const CYCLE_ORDER: SyncType[] = [
  "SINCRONIZACAO_CLIENTES",
  "SINCRONIZACAO_PRODUTOS",
  "SINCRONIZACAO_TITULOS",
];

const TYPE_NAME: Record<SyncType, string> = {
  SINCRONIZACAO_CLIENTES: "clientes",
  SINCRONIZACAO_PRODUTOS: "produtos",
  SINCRONIZACAO_TITULOS: "títulos",
};

// The report is JSON written by this module; BACK-03 rows hold only
// `itensIgnorados`, and rows still in progress hold nothing.
const reportSchema = z
  .object({
    itensIgnorados: z.array(z.unknown()).optional(),
    modo: z.enum(["COMPLETA", "INCREMENTAL"]).optional(),
    itensAlterados: z.number().optional(),
    segundosAguardandoLimite: z.number().optional(),
  })
  .nullable()
  .catch(null);

type Report = NonNullable<z.infer<typeof reportSchema>>;

function reportOf(row: RunRecord): Report {
  return reportSchema.parse(row.relatorio) ?? {};
}

// A row without a recorded mode is a full load when no run of its type had
// ended SUCESSO before it (the first SUCESSO is itself a full load).
function modeOf(
  row: RunRecord,
  primeiroSucesso: CyclePage["primeiroSucesso"],
): ModoCarga {
  const recorded = reportOf(row).modo;
  if (recorded !== undefined) return recorded;
  const first = primeiroSucesso[row.tipo];
  return first === undefined || row.iniciouEm.getTime() <= first.getTime()
    ? "COMPLETA"
    : "INCREMENTAL";
}

function listOf(names: string[]): string {
  return names.length <= 1
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} e ${names.at(-1) ?? ""}`;
}

function typeText(
  rows: RunRecord[],
  primeiroSucesso: CyclePage["primeiroSucesso"],
): string {
  const full = rows.filter(
    (row) => modeOf(row, primeiroSucesso) === "COMPLETA",
  );
  // As the prototype: "Incremental · clientes, produtos, títulos". The rows
  // are already in cycle order.
  const types = rows.map((row) => TYPE_NAME[row.tipo]).join(", ");
  if (full.length === 0) return `Incremental · ${types}`;
  if (full.length === rows.length) return `Carga completa · ${types}`;
  return `Incremental · carga completa de ${listOf(
    full.map((row) => TYPE_NAME[row.tipo]),
  )}`;
}

/** An unavailable ERP, read from the cause the safe detail carries. */
function unavailableCause(text: string): string {
  const status = /ERP status (\d+)/.exec(text)?.[1];
  if (status !== undefined) return `ERP fora do ar (${status})`;
  if (text.includes("cause SEM_RESPOSTA"))
    return "ERP fora do ar (sem resposta)";
  if (text.includes("cause CHAVE_RECUSADA")) {
    return "ERP recusou a chave de acesso";
  }
  if (text.includes("cause RESPOSTA_INVALIDA")) {
    return "resposta do ERP fora do formato esperado";
  }
  // A row recorded before the cause existed (BACK-03).
  return "ERP fora do ar";
}

/** The failure cause, read from the safe detail's fixed prefixes. */
function causeOf(detalhe: string | null): string {
  const text = detalhe ?? "";
  if (text.startsWith("ErpIndisponivelError")) return unavailableCause(text);
  if (text.startsWith("ErpLimiteDeUsoError"))
    return "limite de uso do ERP (429)";
  if (text.startsWith("Full load incomplete")) return "carga incompleta";
  if (text.startsWith("Run abandoned")) return "execução interrompida";
  if (text.startsWith("Prisma")) return "erro ao gravar";
  if (text.startsWith("ErpRecusouError")) {
    const status = /ERP status (\d+)/.exec(text)?.[1];
    return status === undefined
      ? "ERP recusou a leitura"
      : `ERP recusou a leitura (${status})`;
  }
  return "erro inesperado";
}

function resultText(row: RunRecord): string {
  switch (row.resultado) {
    case "EM_ANDAMENTO":
      return "Em andamento";
    case "PARCIAL": {
      const skipped = reportOf(row).itensIgnorados?.length ?? 0;
      return `Parcial · ${String(skipped)} item(ns) ignorado(s)`;
    }
    case "FALHA":
      return `Falhou · ${causeOf(row.detalhe)}`;
    case "SUCESSO":
      return "OK";
  }
}

function worstOf(rows: RunRecord[]): RunRecord | undefined {
  return rows.reduce<RunRecord | undefined>(
    (worst, row) =>
      worst === undefined ||
      RESULT_SEVERITY[row.resultado] > RESULT_SEVERITY[worst.resultado]
        ? row
        : worst,
    undefined,
  );
}

/**
 * Describes one scheduled cycle (its rows share a start) for the run list:
 * type text, worst result as enum and text, and "N lidos · M alterados".
 */
export function describeCycle(
  cycle: readonly RunRecord[],
  primeiroSucesso: CyclePage["primeiroSucesso"],
): SyncRunItem {
  const rows = [...cycle].sort(
    (a, b) => CYCLE_ORDER.indexOf(a.tipo) - CYCLE_ORDER.indexOf(b.tipo),
  );
  const worst = worstOf(rows);
  if (worst === undefined) throw new Error("A cycle has at least one run.");

  const waited = rows.reduce(
    (total, row) => total + (reportOf(row).segundosAguardandoLimite ?? 0),
    0,
  );
  const resultado: ResultadoRegistro = worst.resultado;
  let resultadoTexto: string;
  if (rows.every((row) => row.resultado === "SUCESSO")) {
    resultadoTexto =
      waited > 0
        ? `Limite de uso atingido (429) · aguardou ${String(waited)} s e continuou`
        : "OK";
  } else {
    resultadoTexto = resultText(worst);
    if (rows.some((row) => row.resultado !== worst.resultado)) {
      resultadoTexto += ` em ${TYPE_NAME[worst.tipo]}`;
    }
    if (waited > 0 && (resultado === "PARCIAL" || resultado === "FALHA")) {
      resultadoTexto += ` · aguardou ${String(waited)} s`;
    }
  }

  const lidos = rows.reduce((total, row) => total + row.itensLidos, 0);
  const alterados = rows.reduce(
    (total, row) => total + (reportOf(row).itensAlterados ?? 0),
    0,
  );
  return {
    iniciouEm: worst.iniciouEm,
    tipo: typeText(rows, primeiroSucesso),
    resultado,
    resultadoTexto,
    detalhe: `${String(lidos)} lidos · ${String(alterados)} alterados`,
  };
}
