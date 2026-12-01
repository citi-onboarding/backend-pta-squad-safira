import {
  buildClassificationRequest,
  buildTriageRequest,
} from "../../../src/modules/triage/triage-request.js";
import type { ProviderResponse, TriageProvider } from "./triage-provider.js";

interface AnthropicResponse {
  content: readonly { type: string; text?: string }[];
  stop_reason: string | null;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens: number | null;
    cache_read_input_tokens: number | null;
  };
}

type AnthropicRequest =
  | ReturnType<typeof buildTriageRequest>
  | ReturnType<typeof buildClassificationRequest>;

/** The part of the Anthropic SDK client the spike uses. */
export interface AnthropicMessagesClient {
  messages: {
    create(params: AnthropicRequest): Promise<AnthropicResponse>;
  };
}

// The SDK's `messages.parse` throws when an answer is not JSON or breaks a
// rule of the Zod schema (for example a contract without an end date and
// without its duration), which stopped the 2026-12-01 run. The spike reads
// the raw text instead, as the Gemini provider does, and the runner validates
// it: such an answer counts as invalid, with its usage kept.
function parseJson(content: AnthropicResponse["content"]): unknown {
  const text = content
    .filter((block) => block.type === "text")
    .map((block) => block.text ?? "")
    .join("");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function createAnthropicProvider(
  client: AnthropicMessagesClient,
): TriageProvider {
  async function send(params: AnthropicRequest): Promise<ProviderResponse> {
    const response = await client.messages.create(params);
    return {
      parsed_output: parseJson(response.content),
      completed: response.stop_reason === "end_turn",
      stopReason: response.stop_reason,
      usage: {
        input: response.usage.input_tokens,
        output: response.usage.output_tokens,
        cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
        cacheRead: response.usage.cache_read_input_tokens ?? 0,
      },
    };
  }
  return {
    triage: (input) => send(buildTriageRequest(input)),
    classify: (input) => send(buildClassificationRequest(input)),
  };
}
