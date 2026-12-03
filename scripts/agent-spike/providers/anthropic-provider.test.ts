import { describe, expect, it, vi } from "vitest";

import {
  buildClassificationRequest,
  buildTriageRequest,
} from "../../../src/modules/triage/triage-request.js";
import type { TriageRequestInput } from "../../../src/modules/triage/triage-request.js";
import { createAnthropicProvider } from "./anthropic-provider.js";

const input: TriageRequestInput = {
  tipo: "pedido",
  modelo: "claude-haiku-5-5",
  effort: "medium",
  documento: { formato: "texto", texto: "Pedido OC-1" },
  referencia: { clientes: [], produtos: [] },
};

interface FakeAnswer {
  /** The text the model wrote, as the API returns it. */
  text: string;
  stop_reason: string | null;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens: number | null;
    cache_read_input_tokens: number | null;
  };
}

const usage = {
  input_tokens: 1,
  output_tokens: 1,
  cache_creation_input_tokens: null,
  cache_read_input_tokens: null,
};

// `create` answers as the API does: content blocks with the model's text.
function fakeClient(answer: FakeAnswer) {
  const raw = {
    content: [
      { type: "thinking", thinking: "…" },
      { type: "text", text: answer.text },
    ],
    stop_reason: answer.stop_reason,
    usage: answer.usage,
  };
  return {
    messages: {
      create: vi.fn((_params: unknown) => Promise.resolve(raw)),
    },
  };
}

function sentRequest(client: ReturnType<typeof fakeClient>): unknown {
  return client.messages.create.mock.calls[0]?.[0];
}

describe("createAnthropicProvider", () => {
  it("sends the triage request built for the document", async () => {
    const client = fakeClient({ text: "{}", stop_reason: "end_turn", usage });

    await createAnthropicProvider(client).triage(input);

    // The output format carries functions, so compare its data fields.
    const built = buildTriageRequest(input);
    expect(client.messages.create).toHaveBeenCalledTimes(1);
    expect(sentRequest(client)).toMatchObject({
      model: built.model,
      max_tokens: built.max_tokens,
      system: built.system,
      messages: built.messages,
      output_config: {
        effort: built.output_config.effort,
        format: { schema: built.output_config.format.schema },
      },
    });
  });

  it("maps a finished response and its usage", async () => {
    const provider = createAnthropicProvider(
      fakeClient({
        text: '{"numero_documento":"OC-1"}',
        stop_reason: "end_turn",
        usage: {
          input_tokens: 10_000,
          output_tokens: 1_000,
          cache_creation_input_tokens: 300,
          cache_read_input_tokens: 200,
        },
      }),
    );

    await expect(provider.triage(input)).resolves.toEqual({
      parsed_output: { numero_documento: "OC-1" },
      completed: true,
      stopReason: "end_turn",
      usage: { input: 10_000, output: 1_000, cacheWrite: 300, cacheRead: 200 },
    });
  });

  it("returns an answer that breaks a schema rule instead of throwing", async () => {
    // Valid JSON in the requested shape, but a contract without an end date
    // and without its duration: the Zod refinement rejects it.
    const text =
      '{"tipo":"contrato","data_fim_vigencia":null,"vigencia_meses":null}';
    const provider = createAnthropicProvider(
      fakeClient({
        text,
        stop_reason: "end_turn",
        usage: {
          input_tokens: 900,
          output_tokens: 300,
          cache_creation_input_tokens: null,
          cache_read_input_tokens: 9_000,
        },
      }),
    );

    await expect(provider.triage(input)).resolves.toEqual({
      parsed_output: JSON.parse(text) as unknown,
      completed: true,
      stopReason: "end_turn",
      usage: { input: 900, output: 300, cacheWrite: 0, cacheRead: 9_000 },
    });
  });

  it("returns a null answer when the text is not JSON, as the Gemini provider does", async () => {
    const provider = createAnthropicProvider(
      fakeClient({
        text: '{"numero_documento": "OC-',
        stop_reason: "end_turn",
        usage,
      }),
    );

    await expect(provider.triage(input)).resolves.toMatchObject({
      parsed_output: null,
      completed: true,
      usage: { input: 1, output: 1 },
    });
  });

  it("marks a truncated response as not completed, with no proposal, and counts missing cache as zero", async () => {
    // A max_tokens cut leaves half a JSON object.
    const provider = createAnthropicProvider(
      fakeClient({
        text: '{"numero_documento": "OC-1", "itens": [',
        stop_reason: "max_tokens",
        usage: {
          input_tokens: 5,
          output_tokens: 6,
          cache_creation_input_tokens: null,
          cache_read_input_tokens: null,
        },
      }),
    );

    await expect(provider.triage(input)).resolves.toEqual({
      parsed_output: null,
      completed: false,
      stopReason: "max_tokens",
      usage: { input: 5, output: 6, cacheWrite: 0, cacheRead: 0 },
    });
  });
});

describe("Anthropic classification", () => {
  it("sends the classification request and maps the answer", async () => {
    const client = fakeClient({
      text: '{"tipo":"pedido"}',
      stop_reason: "end_turn",
      usage: {
        input_tokens: 800,
        output_tokens: 5,
        cache_creation_input_tokens: null,
        cache_read_input_tokens: null,
      },
    });
    const classifyInput = {
      modelo: "claude-haiku-5-5",
      effort: "medium",
      documento: { formato: "texto", texto: "Pedido OC-1" },
    } as const;

    const answer =
      await createAnthropicProvider(client).classify(classifyInput);

    const built = buildClassificationRequest(classifyInput);
    expect(sentRequest(client)).toMatchObject({
      model: built.model,
      system: built.system,
      messages: built.messages,
      output_config: { format: { schema: built.output_config.format.schema } },
    });
    expect(answer).toEqual({
      parsed_output: { tipo: "pedido" },
      completed: true,
      stopReason: "end_turn",
      usage: { input: 800, output: 5, cacheWrite: 0, cacheRead: 0 },
    });
  });
});
