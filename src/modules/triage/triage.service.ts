import type Anthropic from "@anthropic-ai/sdk";
import type { ZodType } from "zod";

import {
  buildAgentClassificationRequest,
  buildAgentTriageRequest,
  proposalSchema,
  toCustomerReference,
} from "./triage-request.js";
import type { CustomerReference } from "./triage-request.js";
import {
  agentClassificationSchema,
  customerToolArguments,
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
type CustomerTool = keyof typeof customerToolArguments;

interface AgentMessage {
  stop_reason: Anthropic.StopReason | null;
  content: readonly AgentBlock[];
}

export interface TriageModelClient {
  messages: {
    create(
      request: AgentRequest,
      options: { maxRetries: number },
    ): Promise<AgentMessage>;
  };
}

interface CustomerLookups {
  findByCnpj(cnpj: string): Promise<readonly CustomerReference[]>;
  findByName(name: string): Promise<readonly CustomerReference[]>;
}

interface AgentDependencies {
  client: TriageModelClient;
  customers: CustomerLookups;
}

interface AgentTrace {
  passos: { acao: string; detalhe: string }[];
  ferramentasChamadas: { nome: CustomerTool; totalResultados: number }[];
}

type AgentFailure =
  | "INVALID_MODEL_RESPONSE"
  | "PROVIDER_REJECTED_DOCUMENT"
  | "UNREADABLE_DOCUMENT";

type AgentResult = AgentTrace & {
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
    | { situacao: "ERRO"; tipo: null; motivo: null; erro: AgentFailure }
  );

type TurnResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: Exclude<AgentFailure, "UNREADABLE_DOCUMENT"> };

async function lookupCustomers(
  customers: CustomerLookups,
  block: Anthropic.ToolUseBlockParam,
): Promise<{
  nome: CustomerTool;
  matches: readonly CustomerReference[];
} | null> {
  switch (block.name) {
    case "buscar_cliente_por_cnpj": {
      const input = customerToolArguments.buscar_cliente_por_cnpj.safeParse(
        block.input,
      );
      return input.success
        ? {
            nome: block.name,
            matches: await customers.findByCnpj(input.data.cnpj),
          }
        : null;
    }
    case "buscar_cliente_por_nome": {
      const input = customerToolArguments.buscar_cliente_por_nome.safeParse(
        block.input,
      );
      return input.success
        ? {
            nome: block.name,
            matches: await customers.findByName(input.data.nome),
          }
        : null;
    }
    default:
      return null;
  }
}

function readJson(content: readonly AgentBlock[]): unknown {
  const text = content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function runStructuredTurn<T>(
  { client, customers }: AgentDependencies,
  request: AgentRequest,
  schema: ZodType<T>,
  trace: AgentTrace,
): Promise<TurnResult<T>> {
  const messages = [...request.messages];
  const invalid = { ok: false, error: "INVALID_MODEL_RESPONSE" } as const;

  for (;;) {
    let response: AgentMessage;
    try {
      response = await client.messages.create(
        { ...request, messages: [...messages] },
        { maxRetries: 0 },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        "status" in error &&
        (error.status === 400 || error.status === 413)
      ) {
        return { ok: false, error: "PROVIDER_REJECTED_DOCUMENT" };
      }
      throw error;
    }

    if (response.stop_reason === "end_turn") {
      const result = schema.safeParse(readJson(response.content));
      return result.success ? { ok: true, data: result.data } : invalid;
    }
    if (response.stop_reason !== "tool_use") return invalid;

    const toolCalls = response.content.filter(
      (block) => block.type === "tool_use",
    );
    if (toolCalls.length === 0) return invalid;

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    for (const block of toolCalls) {
      const lookup = await lookupCustomers(customers, block);
      if (lookup === null) return invalid;
      const { nome, matches } = lookup;
      toolResults.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: JSON.stringify(matches.map(toCustomerReference)),
      });
      trace.ferramentasChamadas.push({ nome, totalResultados: matches.length });
      trace.passos.push({
        acao: "LOOK_UP_CUSTOMER",
        detalhe: `${nome} returned ${String(matches.length)} customer matches.`,
      });
    }

    const assistantContent = response.content.filter(
      (block) =>
        block.type === "text" ||
        block.type === "tool_use" ||
        block.type === "thinking" ||
        block.type === "redacted_thinking",
    );
    messages.push(
      { role: "assistant", content: assistantContent },
      { role: "user", content: toolResults },
    );
  }
}

const documentTypes = {
  pedido: "PEDIDO",
  contrato: "CONTRATO",
  outro: "OUTRO",
} as const;

export async function runDocumentTriageAgent(
  dependencies: AgentDependencies,
  { pdf, model }: { pdf: Buffer; model: string },
): Promise<AgentResult> {
  const trace: AgentTrace = {
    passos: [{ acao: "READ_DOCUMENT", detalhe: "Read the submitted PDF." }],
    ferramentasChamadas: [],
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
      erro,
    };
  }

  const input = {
    modelo: model,
    documento: { formato: "pdf", base64: pdf.toString("base64") } as const,
  };
  const classification = await runStructuredTurn(
    dependencies,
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
    detalhe: `Classified the document as ${documentType}.`,
  });

  let cnpjNoDocumento: string | null = null;
  let nomeNoDocumento: string | null = null;
  if (tipo !== "outro") {
    const extraction = await runStructuredTurn<
      PropostaPedido | PropostaContrato
    >(
      dependencies,
      buildAgentTriageRequest({ ...input, tipo }),
      proposalSchema(tipo),
      trace,
    );
    if (!extraction.ok) return unread(extraction.error);
    cnpjNoDocumento = extraction.data.cnpj_no_documento;
    nomeNoDocumento = extraction.data.nome_cliente_no_documento;
    for (const observation of extraction.data.alertas) {
      const alreadyReported = observacoes.some(
        ({ categoria, detalhe }) =>
          categoria === observation.categoria &&
          detalhe === observation.detalhe,
      );
      if (!alreadyReported) observacoes.push(observation);
    }
    trace.passos.push({
      acao: "EXTRACT_DOCUMENT",
      detalhe: "Extracted customer details from the document.",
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
    erro: null,
  };
}
