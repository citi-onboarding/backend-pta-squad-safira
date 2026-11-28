import {
  buildClassificationRequest,
  buildTriageRequest,
} from "../../../src/modules/triage/triage-request.js";
import type { ProviderResponse, TriageProvider } from "./triage-provider.js";

interface AnthropicResponse {
  parsed_output: unknown;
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
    parse(params: AnthropicRequest): Promise<AnthropicResponse>;
  };
}

export function createAnthropicProvider(
  client: AnthropicMessagesClient,
): TriageProvider {
  async function send(params: AnthropicRequest): Promise<ProviderResponse> {
    const response = await client.messages.parse(params);
    return {
      parsed_output: response.parsed_output,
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
