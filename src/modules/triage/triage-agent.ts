import { setTimeout as sleep } from "node:timers/promises";

import Anthropic from "@anthropic-ai/sdk";
import type { ZodError, ZodType } from "zod";

import {
  CALL_TIMEOUT_MS,
  DOCUMENT_BUDGET_MS,
  MAX_LOOKUP_ROUNDS,
  providerFailure,
  recordedModel,
  recordedToolName,
  retryDelayMs,
  totalCost,
  usesFallbackModel,
} from "./agent-policy.js";
import { allowedTools, isAllowedTool } from "./allowed-tools.js";
import type { AllowedToolName } from "./allowed-tools.js";
import { costOf } from "./pricing.js";
import type { TokenUsage } from "./pricing.js";
import {
  buildAgentClassificationRequest,
  buildAgentTriageRequest,
  toCustomerReference,
} from "./triage-request.js";
import type { CustomerReference } from "./triage-request.js";
import {
  agentClassificationSchema,
  propostaContratoSchema,
  propostaPedidoSchema,
} from "./triage.schemas.js";
import type {
  ModelObservation,
  PropostaContrato,
  PropostaPedido,
} from "./triage.schemas.js";

type AgentRequest = Anthropic.MessageCreateParamsNonStreaming;
type AgentBlock =
  | Anthropic.ContentBlock
  | Anthropic.TextBlockParam
  | Anthropic.ToolUseBlockParam;

interface AgentMessage {
  stop_reason: Anthropic.StopReason | null;
  content: readonly AgentBlock[];
  usage?: Pick<Anthropic.Usage, "input_tokens" | "output_tokens"> &
    Partial<
      Pick<
        Anthropic.Usage,
        "cache_creation_input_tokens" | "cache_read_input_tokens"
      >
    >;
}

export interface TriageModelClient {
  messages: {
    create(
      request: AgentRequest,
      options: { maxRetries: number; timeout: number; signal: AbortSignal },
    ): Promise<AgentMessage>;
  };
}

/** Time sources of the agent, injected so limits are testable without waiting. */
export interface AgentClock {
  now(): number;
  wait(ms: number): Promise<unknown>;
  deadline(ms: number): AbortSignal;
}

export const systemClock: AgentClock = {
  now: () => performance.now(),
  wait: (ms) => sleep(ms),
  deadline: (ms) => AbortSignal.timeout(ms),
};

export interface CustomerLookups {
  findByCnpj(cnpj: string): Promise<readonly CustomerReference[]>;
  findByName(name: string): Promise<readonly CustomerReference[]>;
}

/** IA-04: only whether a contract number is registered. */
export interface ContractLookups {
  numberExists(numero: string): Promise<boolean>;
}

interface AgentDependencies {
  client: TriageModelClient;
  customers: CustomerLookups;
  contracts: ContractLookups;
  clock: AgentClock;
}

interface ToolCallRecord {
  nome: string;
  entrada: Record<string, string> | null;
  totalResultados: number;
  codigos: string[];
  recusada: boolean;
}

interface AgentTrace {
  passos: { acao: string; detalhe: string }[];
  ferramentasChamadas: ToolCallRecord[];
  modelCalls: { model: string; usage: TokenUsage | null }[];
}

/** State shared by every model call of one document. */
interface AgentRun {
  model: string;
  fallbackModel: string;
  usingFallback: boolean;
  startedAt: number;
}

type AgentFailure =
  | "INVALID_MODEL_RESPONSE"
  | "MODEL_OUTPUT_TRUNCATED"
  | "MODEL_TIMEOUT"
  | "TIME_BUDGET_EXCEEDED"
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_REJECTED_DOCUMENT"
  | "UNREADABLE_DOCUMENT";

export type FileFailure =
  "FILE_TOO_LARGE" | "INVALID_PDF" | "TOO_MANY_PAGES" | "STORAGE_UNAVAILABLE";

export type AgentResult = AgentTrace & {
  contratoProposto: PropostaContrato | null;
  cnpjNoDocumento: string | null;
  nomeNoDocumento: string | null;
  observacoes: ModelObservation[];
} & (
    | {
        situacao: "AGUARDANDO_CONFIRMACAO";
        tipo: "PEDIDO" | "CONTRATO" | "OUTRO";
        motivo: string;
        erro: null;
      }
    | {
        situacao: "ERRO";
        tipo: null;
        motivo: null;
        erro: AgentFailure | FileFailure;
      }
  );

type CallFailure = Exclude<AgentFailure, "UNREADABLE_DOCUMENT">;
type TurnResult<T> = { ok: true; data: T } | { ok: false; error: CallFailure };

type RegistryLookups = Pick<AgentDependencies, "customers" | "contracts">;

/** A lookup that ran: what the execution records and the model receives. */
interface LookupOutcome {
  entrada: Record<string, string>;
  totalResultados: number;
  codigos: string[];
  content: string;
  passo: { acao: string; detalhe: string };
}

type ToolLookup = (
  lookups: RegistryLookups,
  input: unknown,
) => Promise<LookupOutcome | { problem: string }>;

/** Validates a tool's arguments and looks them up, or says what is invalid. */
function customerLookup<Args extends Record<string, string>>(
  label: string,
  schema: ZodType<Args>,
  find: (
    customers: CustomerLookups,
    args: Args,
  ) => Promise<readonly CustomerReference[]>,
): ToolLookup {
  return async ({ customers }, input) => {
    const args = schema.safeParse(input);
    if (!args.success) return { problem: describeIssues(args.error) };
    const matches = await find(customers, args.data);
    return {
      entrada: args.data,
      totalResultados: matches.length,
      codigos: matches.map(({ codigo }) => codigo),
      content: JSON.stringify(matches.map(toCustomerReference)),
      passo: {
        acao: "LOOK_UP_CUSTOMER",
        detalhe: `${label} encontrou ${customerCount(matches.length)}.`,
      },
    };
  };
}

const toolLookups: Record<AllowedToolName, ToolLookup> = {
  buscar_cliente_por_cnpj: customerLookup(
    "A busca do cliente pelo CNPJ",
    allowedTools.buscar_cliente_por_cnpj.arguments,
    (customers, { cnpj }) => customers.findByCnpj(cnpj),
  ),
  buscar_cliente_por_nome: customerLookup(
    "A busca do cliente pelo nome",
    allowedTools.buscar_cliente_por_nome.arguments,
    (customers, { nome }) => customers.findByName(nome),
  ),
  async consultar_contratos({ contracts }, input) {
    const args = allowedTools.consultar_contratos.arguments.safeParse(input);
    if (!args.success) return { problem: describeIssues(args.error) };
    const { numero } = args.data;
    // Only whether the number is registered, nothing else about the contract.
    const cadastrado = await contracts.numberExists(numero);
    const total = cadastrado ? 1 : 0;
    return {
      entrada: args.data,
      totalResultados: total,
      codigos: [],
      content: JSON.stringify({ numero, cadastrado }),
      passo: {
        acao: "LOOK_UP_CONTRACT",
        detalhe: `A consulta do contrato pelo número encontrou ${contractCount(total)}.`,
      },
    };
  },
};

function parseAnswer<T>(
  content: readonly AgentBlock[],
  schema: ZodType<T>,
): { ok: true; data: T } | { ok: false; problem: string } {
  const text = content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, problem: "The answer is not valid JSON." };
  }
  const result = schema.safeParse(value);
  return result.success
    ? { ok: true, data: result.data }
    : { ok: false, problem: describeIssues(result.error) };
}

// Zod messages state the rule, not the received value.
function describeIssues(error: ZodError): string {
  return error.issues
    .map(({ path, message }) => `${path.join(".") || "answer"}: ${message}`)
    .join("\n");
}

function conversationContent(content: readonly AgentBlock[]) {
  return content.filter(
    (block) =>
      block.type === "text" ||
      block.type === "tool_use" ||
      block.type === "thinking" ||
      block.type === "redacted_thinking",
  );
}

function tokenUsage(usage: AgentMessage["usage"]): TokenUsage | null {
  if (!usage) return null;
  return {
    input: usage.input_tokens,
    output: usage.output_tokens,
    cacheWrite: usage.cache_creation_input_tokens ?? 0,
    cacheRead: usage.cache_read_input_tokens ?? 0,
  };
}

/** Rejects when the signal aborts, even if the client ignores it. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      reject(new Error("The model call passed its time limit."));
    };
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", abort);
    });
    if (signal.aborted) abort();
  });
}

function fitsBudget(clock: AgentClock, run: AgentRun, waitMs: number): boolean {
  const spent = clock.now() - run.startedAt;
  return spent + waitMs + CALL_TIMEOUT_MS <= DOCUMENT_BUDGET_MS;
}

/** One model call, with its single new attempt and the fallback model. */
async function callModel(
  { client, clock }: AgentDependencies,
  run: AgentRun,
  request: AgentRequest,
  turn: { providerRetried: boolean },
  trace: AgentTrace,
): Promise<TurnResult<AgentMessage>> {
  for (;;) {
    if (!fitsBudget(clock, run, 0)) {
      return { ok: false, error: "TIME_BUDGET_EXCEEDED" };
    }
    const signal = clock.deadline(CALL_TIMEOUT_MS);
    const call: AgentTrace["modelCalls"][number] = {
      model: run.model,
      usage: null,
    };
    trace.modelCalls.push(call);
    try {
      const response = await untilAborted(
        client.messages.create(
          { ...request, model: run.model },
          { maxRetries: 0, timeout: CALL_TIMEOUT_MS, signal },
        ),
        signal,
      );
      call.usage = tokenUsage(response.usage);
      return { ok: true, data: response };
    } catch (error) {
      if (
        signal.aborted ||
        error instanceof Anthropic.APIConnectionTimeoutError
      ) {
        return { ok: false, error: "MODEL_TIMEOUT" };
      }
      const failure = providerFailure(error);
      if (failure === "REJECTED") {
        return { ok: false, error: "PROVIDER_REJECTED_DOCUMENT" };
      }
      if (failure === "OTHER") {
        return { ok: false, error: "PROVIDER_UNAVAILABLE" };
      }
      if (!turn.providerRetried) {
        turn.providerRetried = true;
        const delay = retryDelayMs(error);
        if (!fitsBudget(clock, run, delay)) {
          return { ok: false, error: "TIME_BUDGET_EXCEEDED" };
        }
        trace.passos.push({
          acao: "RETRY_PROVIDER_ERROR",
          detalhe:
            "O agente tentou a IA de novo depois de um erro do provedor.",
        });
        await clock.wait(delay);
        continue;
      }
      if (!usesFallbackModel(failure) || run.usingFallback) {
        return { ok: false, error: "PROVIDER_UNAVAILABLE" };
      }
      run.usingFallback = true;
      run.model = run.fallbackModel;
      trace.passos.push({
        acao: "USE_FALLBACK_MODEL",
        detalhe:
          "O agente passou a usar o modelo reserva porque o principal continuou indisponível.",
      });
    }
  }
}

function customerCount(count: number): string {
  return count === 1 ? "1 cliente" : `${String(count)} clientes`;
}

function contractCount(count: number): string {
  return count === 1 ? "1 contrato" : `${String(count)} contratos`;
}

/**
 * Runs one requested tool, or refuses it when the request did not offer it.
 * Invalid arguments run nothing and go back to the model as an error, like an
 * answer outside the schema.
 */
async function runTool(
  lookups: RegistryLookups,
  offered: ReadonlySet<string>,
  block: Anthropic.ToolUseBlockParam,
  trace: AgentTrace,
): Promise<{ result: Anthropic.ToolResultBlockParam; invalid: boolean }> {
  if (!isAllowedTool(block.name) || !offered.has(block.name)) {
    trace.ferramentasChamadas.push({
      nome: recordedToolName(block.name),
      entrada: null,
      totalResultados: 0,
      codigos: [],
      recusada: true,
    });
    trace.passos.push({
      acao: "REFUSE_TOOL",
      detalhe:
        "Um pedido de ferramenta fora da lista permitida foi recusado; nada foi executado.",
    });
    return {
      result: {
        type: "tool_result",
        tool_use_id: block.id,
        is_error: true,
        content: "This tool is not available. Nothing was executed.",
      },
      invalid: false,
    };
  }
  const lookup = await toolLookups[block.name](lookups, block.input);
  if ("problem" in lookup) {
    return {
      result: {
        type: "tool_result",
        tool_use_id: block.id,
        is_error: true,
        content: `The arguments do not match the tool's format:\n${lookup.problem}\nCall the tool again with corrected arguments.`,
      },
      invalid: true,
    };
  }
  const { entrada, totalResultados, codigos, content, passo } = lookup;
  trace.ferramentasChamadas.push({
    nome: block.name,
    entrada,
    totalResultados,
    codigos,
    recusada: false,
  });
  trace.passos.push(passo);
  return {
    result: { type: "tool_result", tool_use_id: block.id, content },
    invalid: false,
  };
}

const retryInvalidResponse = {
  acao: "RETRY_INVALID_RESPONSE",
  detalhe: "O agente pediu a resposta de novo porque ela veio fora do formato.",
};

async function runStructuredTurn<T>(
  dependencies: AgentDependencies,
  run: AgentRun,
  request: AgentRequest,
  schema: ZodType<T>,
  trace: AgentTrace,
): Promise<TurnResult<T>> {
  const messages = [...request.messages];
  const invalid = { ok: false, error: "INVALID_MODEL_RESPONSE" } as const;
  const turn = { providerRetried: false };
  // The allowed list of this request is exactly what it offered.
  const offered = new Set(
    (request.tools ?? []).flatMap((tool) =>
      "name" in tool ? [tool.name] : [],
    ),
  );
  let answerRetried = false;
  let round = 0;

  for (;;) {
    const call = await callModel(
      dependencies,
      run,
      { ...request, messages: [...messages] },
      turn,
      trace,
    );
    if (!call.ok) return call;
    const response = call.data;

    if (response.stop_reason === "max_tokens") {
      return { ok: false, error: "MODEL_OUTPUT_TRUNCATED" };
    }
    if (response.stop_reason === "end_turn") {
      const answer = parseAnswer(response.content, schema);
      if (answer.ok) return answer;
      if (answerRetried) return invalid;
      answerRetried = true;
      trace.passos.push(retryInvalidResponse);
      const previous = conversationContent(response.content);
      if (previous.length > 0) {
        messages.push({ role: "assistant", content: previous });
      }
      messages.push({
        role: "user",
        content: `Your answer does not match the required format:\n${answer.problem}\nAnswer again with only the corrected JSON.`,
      });
      continue;
    }
    if (response.stop_reason !== "tool_use") return invalid;
    if (round === MAX_LOOKUP_ROUNDS) return invalid;
    round += 1;

    const toolCalls = response.content.filter(
      (block) => block.type === "tool_use",
    );
    if (toolCalls.length === 0) return invalid;

    // Invalid arguments share the single new attempt of the answer.
    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    let invalidArguments = false;
    for (const block of toolCalls) {
      const { result, invalid: wrong } = await runTool(
        dependencies,
        offered,
        block,
        trace,
      );
      invalidArguments ||= wrong;
      toolResults.push(result);
    }
    if (invalidArguments) {
      if (answerRetried) return invalid;
      answerRetried = true;
      trace.passos.push(retryInvalidResponse);
    }

    messages.push(
      { role: "assistant", content: conversationContent(response.content) },
      { role: "user", content: toolResults },
    );
  }
}

// How a step names the document type and the customer lookups; the person
// reviewing the triage reads every step (US-018), so they are in Portuguese.
const documentTypes = {
  pedido: "PEDIDO",
  contrato: "CONTRATO",
  outro: "OUTRO",
} as const;

const documentTypeNames = {
  pedido: "pedido",
  contrato: "contrato",
  outro: "outro documento",
} as const;

export async function runDocumentTriageAgent(
  dependencies: AgentDependencies,
  {
    pdf,
    model,
    fallbackModel,
  }: { pdf: Buffer; model: string; fallbackModel: string },
): Promise<AgentResult> {
  const trace: AgentTrace = {
    passos: [{ acao: "READ_DOCUMENT", detalhe: "O agente leu o PDF enviado." }],
    ferramentasChamadas: [],
    modelCalls: [],
  };
  const run: AgentRun = {
    model,
    fallbackModel,
    usingFallback: false,
    startedAt: dependencies.clock.now(),
  };
  const observacoes: ModelObservation[] = [];

  function unread(erro: AgentFailure): AgentResult {
    trace.passos.push({ acao: "DOCUMENT_READ_FAILED", detalhe: erro });
    return {
      ...trace,
      situacao: "ERRO",
      tipo: null,
      motivo: null,
      contratoProposto: null,
      cnpjNoDocumento: null,
      nomeNoDocumento: null,
      observacoes,
      erro,
    };
  }

  const input = {
    modelo: model,
    documento: { formato: "pdf", base64: pdf.toString("base64") } as const,
  };
  const classification = await runStructuredTurn(
    dependencies,
    run,
    buildAgentClassificationRequest(input),
    agentClassificationSchema,
    trace,
  );
  if (!classification.ok) return unread(classification.error);
  observacoes.push(...classification.data.observacoes);

  const { legivel, tipo, motivo } = classification.data;
  if (!legivel) return unread("UNREADABLE_DOCUMENT");
  if (tipo === undefined || motivo === undefined) {
    return unread("INVALID_MODEL_RESPONSE");
  }
  const documentType = documentTypes[tipo];
  trace.passos.push({
    acao: "CLASSIFY_DOCUMENT",
    detalhe: `O documento foi classificado como ${documentTypeNames[tipo]}.`,
  });

  let cnpjNoDocumento: string | null = null;
  let nomeNoDocumento: string | null = null;
  let contratoProposto: PropostaContrato | null = null;
  if (tipo !== "outro") {
    const request = buildAgentTriageRequest({ ...input, tipo });
    // One turn per type, so a contract keeps its proposal type without a cast.
    let proposta: PropostaPedido | PropostaContrato;
    if (tipo === "contrato") {
      const extraction = await runStructuredTurn(
        dependencies,
        run,
        request,
        propostaContratoSchema,
        trace,
      );
      if (!extraction.ok) return unread(extraction.error);
      proposta = contratoProposto = extraction.data;
    } else {
      const extraction = await runStructuredTurn(
        dependencies,
        run,
        request,
        propostaPedidoSchema,
        trace,
      );
      if (!extraction.ok) return unread(extraction.error);
      proposta = extraction.data;
    }
    cnpjNoDocumento = proposta.cnpj_no_documento;
    nomeNoDocumento = proposta.nome_cliente_no_documento;
    for (const observation of proposta.alertas) {
      const alreadyReported = observacoes.some(
        ({ categoria, detalhe }) =>
          categoria === observation.categoria &&
          detalhe === observation.detalhe,
      );
      if (!alreadyReported) observacoes.push(observation);
    }
    trace.passos.push({
      acao: "EXTRACT_DOCUMENT",
      detalhe: "Os dados do cliente foram lidos do documento.",
    });
  }

  return {
    ...trace,
    situacao: "AGUARDANDO_CONFIRMACAO",
    tipo: documentType,
    motivo,
    contratoProposto,
    cnpjNoDocumento,
    nomeNoDocumento,
    observacoes,
    erro: null,
  };
}

/** The checked price of one call, or null when its model has none. */
function priceOf(
  { model, usage }: { model: string; usage: TokenUsage },
  onDate: string,
): number | null {
  try {
    return costOf(model, usage, onDate);
  } catch {
    return null;
  }
}

/** Calls, tokens, and cost of one execution. */
export function summarizeModelCalls(
  calls: AgentTrace["modelCalls"],
  onDate: string,
) {
  const completed = calls.flatMap(({ model, usage }) =>
    usage ? [{ model, usage }] : [],
  );
  const costs = completed.map((call) => priceOf(call, onDate));
  const total = (tokens: (usage: TokenUsage) => number) =>
    completed.length === 0
      ? null
      : completed.reduce((sum, { usage }) => sum + tokens(usage), 0);

  return {
    unpriced: costs.includes(null),
    record: {
      modelo: recordedModel(calls),
      tentativas: calls.length,
      tokensEntrada: total(
        ({ input, cacheWrite, cacheRead }) => input + cacheWrite + cacheRead,
      ),
      tokensSaida: total(({ output }) => output),
      custoEstimadoMicrodolares: totalCost(costs),
    },
  };
}
