import { FinishReason, ThinkingLevel } from "@google/genai";
import type {
  GenerateContentParameters,
  GenerateContentResponse,
  Part,
} from "@google/genai";
import { z } from "zod";

import { classificacaoSchema } from "../../../src/modules/triage/triage.schemas.js";
import {
  classificationInstructions,
  classificationPrompt,
  documentPrompt,
  MAX_TOKENS,
  proposalSchema,
  referenceBlock,
  triageInstructions,
} from "../../../src/modules/triage/triage-request.js";
import type {
  ClassificationRequestInput,
  DocumentoDeEntrada,
  Effort,
  TriageRequestInput,
} from "../../../src/modules/triage/triage-request.js";
import type { ProviderResponse, TriageProvider } from "./triage-provider.js";

/** The part of the `@google/genai` client the spike uses. */
export interface GeminiModelsClient {
  models: {
    generateContent(
      params: GenerateContentParameters,
    ): Promise<
      Pick<GenerateContentResponse, "text" | "candidates" | "usageMetadata">
    >;
  };
}

// Gemini has no level above XHIGH, so `max` uses the highest one.
const THINKING_LEVELS: Record<Effort, ThinkingLevel> = {
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
  xhigh: ThinkingLevel.XHIGH,
  max: ThinkingLevel.XHIGH,
};

/**
 * Builds a `generateContent` request with the same instructions, reference
 * lists, and document content as the Anthropic request. No tools (RN-19);
 * document content kept apart from the instructions (RN-10); the answer
 * constrained to the proposal contract through a JSON schema.
 */
export function buildGeminiTriageRequest(
  input: TriageRequestInput,
): GenerateContentParameters {
  return geminiRequest({
    modelo: input.modelo,
    effort: input.effort,
    documento: input.documento,
    system: [triageInstructions(input.tipo), referenceBlock(input.referencia)],
    prompt: documentPrompt(input.tipo, input.documento),
    schema: proposalSchema(input.tipo),
  });
}

/**
 * Builds a request that asks only for the document type: the same document
 * content, no reference lists, no tools, and the classification schema.
 */
export function buildGeminiClassificationRequest(
  input: ClassificationRequestInput,
): GenerateContentParameters {
  return geminiRequest({
    modelo: input.modelo,
    effort: input.effort,
    documento: input.documento,
    system: [classificationInstructions()],
    prompt: classificationPrompt(input.documento),
    schema: classificacaoSchema,
  });
}

function geminiRequest(request: {
  modelo: string;
  effort: Effort;
  documento: DocumentoDeEntrada;
  system: string[];
  prompt: string;
  schema: z.ZodType;
}): GenerateContentParameters {
  const prompt: Part = { text: request.prompt };
  const user: Part[] =
    request.documento.formato === "pdf"
      ? [
          {
            inlineData: {
              mimeType: "application/pdf",
              data: request.documento.base64,
            },
          },
          prompt,
        ]
      : [prompt];

  return {
    model: request.modelo,
    contents: [{ role: "user", parts: user }],
    config: {
      systemInstruction: {
        parts: request.system.map((text) => ({ text })),
      },
      maxOutputTokens: MAX_TOKENS,
      responseMimeType: "application/json",
      responseJsonSchema: z.toJSONSchema(request.schema),
      thinkingConfig: { thinkingLevel: THINKING_LEVELS[request.effort] },
    },
  };
}

function parseJson(text: string | undefined): unknown {
  if (text === undefined) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function createGeminiProvider(
  client: GeminiModelsClient,
): TriageProvider {
  async function send(
    params: GenerateContentParameters,
  ): Promise<ProviderResponse> {
    const response = await client.models.generateContent(params);
    const finishReason = response.candidates?.[0]?.finishReason ?? null;
    const metadata = response.usageMetadata;
    const cacheRead = metadata?.cachedContentTokenCount ?? 0;
    return {
      parsed_output: parseJson(response.text),
      completed: finishReason === FinishReason.STOP,
      stopReason: finishReason,
      usage: {
        // Cached tokens are part of the prompt count but bill at the cache price.
        input: (metadata?.promptTokenCount ?? 0) - cacheRead,
        // Thinking tokens bill as output.
        output:
          (metadata?.candidatesTokenCount ?? 0) +
          (metadata?.thoughtsTokenCount ?? 0),
        cacheWrite: 0,
        cacheRead,
      },
    };
  }
  return {
    triage: (input) => send(buildGeminiTriageRequest(input)),
    classify: (input) => send(buildGeminiClassificationRequest(input)),
  };
}
