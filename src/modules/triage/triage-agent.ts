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

interface ProductReference {
  codigo: string;
  descricao: string;
  unidade: string;
  ativo: boolean;
  precoTabelaCentavos: number;
}

/** Order queries; null when the uploader cannot be answered for the code. */
export interface OrderLookups {
  searchProducts(term: string): Promise<readonly ProductReference[]>;
  findStatus(code: string): Promise<string | null>;
  findAvailableCredit(code: string): Promise<number | null>;
  findOverdueReceivables(code: string): Promise<readonly object[] | null>;
}

const noOrderData: OrderLookups = {
  searchProducts: () => Promise.resolve([]),
  findStatus: () => Promise.resolve(null),
  findAvailableCredit: () => Promise.resolve(null),
  findOverdueReceivables: () => Promise.resolve(null),
};

interface AgentDependencies {
  client: TriageModelClient;
  customers: CustomerLookups;
  contracts: ContractLookups;
  orders?: OrderLookups;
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
  cnpjNoDocumento: string | null;
  nomeNoDocumento: string | null;
  observacoes: ModelObservation[];
  itensPropostos: PropostaPedido["itens"] | null;
  contratoProposto: PropostaContrato | null;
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

interface ToolOutcome {
  content: unknown;
  totalResultados: number;
  codigos: string[];
  passo: AgentTrace["passos"][number];
  isError?: true;
}

type ToolLookup = (
  dependencies: AgentDependencies,
  input: unknown,
) => Promise<
  (ToolOutcome & { entrada: Record<string, string> }) | { problem: string }
>;

/** Validates a tool's arguments and looks them up, or says what is invalid. */
function toolLookup<Args extends Record<string, string>>(
  schema: ZodType<Args>,
  run: (dependencies: AgentDependencies, args: Args) => Promise<ToolOutcome>,
): ToolLookup {
  return async (dependencies, input) => {
    const args = schema.safeParse(input);
    if (!args.success) return { problem: describeIssues(args.error) };
    return { entrada: args.data, ...(await run(dependencies, args.data)) };
  };
}

function customerCount(count: number): string {
  return count === 1 ? "1 cliente" : `${String(count)} clientes`;
}

function contractCount(count: number): string {
  return count === 1 ? "1 contrato" : `${String(count)} contratos`;
}

function customerLookup<Args extends Record<string, string>>(
  schema: ZodType<Args>,
  subject: string,
  find: (
    customers: CustomerLookups,
    args: Args,
  ) => Promise<readonly CustomerReference[]>,
): ToolLookup {
  return toolLookup(schema, async ({ customers }, args) => {
    const matches = await find(customers, args);
    return {
      content: matches.map(toCustomerReference),
      totalResultados: matches.length,
      codigos: matches.map(({ codigo }) => codigo),
      passo: {
        acao: "LOOK_UP_CUSTOMER",
        detalhe: `${subject} encontrou ${customerCount(matches.length)}.`,
      },
    };
  });
}

/**
 * A valid argument that cannot be answered (find returns null) is a tool error
 * that does not spend the new attempt.
 */
function orderLookup<Args extends Record<string, string>>(
  schema: ZodType<Args>,
  subject: string,
  [singular, plural]: readonly [string, string],
  find: (
    orders: OrderLookups,
    args: Args,
  ) => Promise<Omit<ToolOutcome, "passo" | "isError"> | null>,
): ToolLookup {
  return toolLookup(schema, async ({ orders = noOrderData }, args) => {
    const found = await find(orders, args);
    const step = (outcome: string) => ({
      acao: "LOOK_UP_ORDER_DATA",
      detalhe: `${subject} ${outcome}.`,
    });
    if (!found) {
      return {
        content: {
          error: "The customer code was not found or is not accessible.",
        },
        totalResultados: 0,
        codigos: [],
        passo: step("não pôde ser concluída"),
        isError: true,
      };
    }
    const noun = found.totalResultados === 1 ? singular : plural;
    return {
      ...found,
      passo: step(`encontrou ${String(found.totalResultados)} ${noun}`),
    };
  });
}

const results = ["resultado", "resultados"] as const;

const toolLookups: Record<AllowedToolName, ToolLookup> = {
  buscar_cliente_por_cnpj: customerLookup(
    allowedTools.buscar_cliente_por_cnpj.arguments,
    "A busca do cliente pelo CNPJ",
    (customers, { cnpj }) => customers.findByCnpj(cnpj),
  ),
  buscar_cliente_por_nome: customerLookup(
    allowedTools.buscar_cliente_por_nome.arguments,
    "A busca do cliente pelo nome",
    (customers, { nome }) => customers.findByName(nome),
  ),
  // Only whether the number is registered, nothing else about the contract.
  consultar_contratos: toolLookup(
    allowedTools.consultar_contratos.arguments,
    async ({ contracts }, { numero }) => {
      const cadastrado = await contracts.numberExists(numero);
      const total = cadastrado ? 1 : 0;
      return {
        content: { numero, cadastrado },
        totalResultados: total,
        codigos: [],
        passo: {
          acao: "LOOK_UP_CONTRACT",
          detalhe: `A consulta do contrato pelo número encontrou ${contractCount(total)}.`,
        },
      };
    },
  ),
  buscar_produto: orderLookup(
    allowedTools.buscar_produto.arguments,
    "A busca de produtos",
    ["produto", "produtos"],
    async (orders, { termo }) => {
      const products = await orders.searchProducts(termo);
      return {
        content: products,
        totalResultados: products.length,
        codigos: products.map(({ codigo }) => codigo),
      };
    },
  ),
  situacao_do_cliente: orderLookup(
    allowedTools.situacao_do_cliente.arguments,
    "A consulta da situação do cliente",
    results,
    async (orders, { cliente }) => {
      const status = await orders.findStatus(cliente);
      return status === null
        ? null
        : { content: { status }, totalResultados: 1, codigos: [cliente] };
    },
  ),
  consultar_credito: orderLookup(
    allowedTools.consultar_credito.arguments,
    "A consulta de crédito",
    results,
    async (orders, { cliente }) => {
      const limiteDisponivelCentavos =
        await orders.findAvailableCredit(cliente);
      return limiteDisponivelCentavos === null
        ? null
        : {
            content: { limiteDisponivelCentavos },
            totalResultados: 1,
            codigos: [cliente],
          };
    },
  ),
  consultar_titulos_vencidos: orderLookup(
    allowedTools.consultar_titulos_vencidos.arguments,
    "A consulta de títulos vencidos",
    ["título vencido", "títulos vencidos"],
    async (orders, { cliente }) => {
      const overdue = await orders.findOverdueReceivables(cliente);
      return overdue === null
        ? null
        : {
            content: overdue,
            totalResultados: overdue.length,
            codigos: [cliente],
          };
    },
  ),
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

/**
 * Runs one requested tool, or refuses it. Invalid arguments run nothing and
 * go back to the model as an error, like an answer outside the schema.
 */
async function runTool(
  dependencies: AgentDependencies,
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
  const lookup = await toolLookups[block.name](dependencies, block.input);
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
  const { entrada, content, totalResultados, codigos, passo, isError } = lookup;
  trace.ferramentasChamadas.push({
    nome: block.name,
    entrada,
    totalResultados,
    codigos,
    recusada: false,
  });
  trace.passos.push(passo);
  return {
    result: {
      type: "tool_result",
      tool_use_id: block.id,
      ...(isError ? { is_error: true } : {}),
      content: JSON.stringify(content),
    },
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
  let answerRetried = false;
  let round = 0;
  const offered = new Set(
    request.tools?.map((tool) => ("name" in tool ? tool.name : "")),
  );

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
      cnpjNoDocumento: null,
      nomeNoDocumento: null,
      observacoes,
      itensPropostos: null,
      contratoProposto: null,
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
  let itensPropostos: PropostaPedido["itens"] | null = null;
  let contratoProposto: PropostaContrato | null = null;
  if (tipo !== "outro") {
    const request = buildAgentTriageRequest({
      ...input,
      tipo,
      observacoesDaClassificacao: classification.data.observacoes,
    });
    // One turn per type, so each proposal keeps its own type without a cast.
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
      itensPropostos = extraction.data.itens;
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
    cnpjNoDocumento,
    nomeNoDocumento,
    observacoes,
    itensPropostos,
    contratoProposto,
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
