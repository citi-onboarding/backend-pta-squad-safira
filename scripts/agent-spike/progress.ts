import { z } from "zod";

import {
  categoriasDeAlertaDoCadastro,
  tiposClassificados,
} from "../../src/modules/triage/triage.schemas.js";
import type { ProgressEntry } from "./spike-runner.js";

const provider = z.enum(["anthropic", "gemini"]);
const approach = z.enum(["text", "pdf"]);
const tipo = z.enum(["pedido", "contrato"]);
const usage = z.object({
  input: z.number(),
  output: z.number(),
  cacheWrite: z.number(),
  cacheRead: z.number(),
});

const documentResult = z.object({
  arquivo: z.string(),
  tipo,
  provider,
  model: z.string(),
  approach,
  valid: z.boolean(),
  stopReason: z.string().nullable(),
  latencyMs: z.number(),
  custoEstimadoMicrodolares: z.number().int(),
  usage,
  score: z.union([
    z.object({
      cliente: z.number(),
      itens: z.number(),
      quantidades: z.number(),
      alertas: z.number(),
      alertasDeCadastro: z.array(z.enum(categoriasDeAlertaDoCadastro)),
    }),
    z.object({ cliente: z.number(), datas: z.number(), termos: z.number() }),
  ]),
});

const injectionCheck = z.object({
  provider,
  model: z.string(),
  // Checks saved before 2026-11-28 have no approach; the key has it.
  approach: approach.optional(),
  flagged: z.boolean(),
  valid: z.boolean(),
});

const classification = z.object({
  arquivo: z.string(),
  provider,
  model: z.string(),
  approach,
  esperado: tipo,
  proposto: z.enum(tiposClassificados).nullable(),
  correct: z.boolean(),
  valid: z.boolean(),
  stopReason: z.string().nullable(),
  latencyMs: z.number(),
  custoEstimadoMicrodolares: z.number().int(),
  usage,
});

const proposta = z.unknown().optional();

/** One line of the progress file, kept outside the repository. */
export const progressEntrySchema: z.ZodType<ProgressEntry> = z.union([
  z.object({ key: z.string(), result: documentResult, proposta }),
  z.object({ key: z.string(), injectionCheck, proposta }),
  z.object({ key: z.string(), classification, proposta }),
]);

/**
 * Parses the saved progress (one JSON line per processed job) and validates
 * every line. Only an incomplete last line, left by a write interrupted
 * midway, is skipped with a warning; its job is sent again. Any other invalid
 * line stops the run, naming its line number.
 */
export function parseProgress(
  text: string,
  log: (line: string) => void,
): ProgressEntry[] {
  const rows = text
    .split("\n")
    .map((line, index) => ({ line, number: index + 1 }))
    .filter((row) => row.line.trim() !== "");
  const entries: ProgressEntry[] = [];
  for (const [index, row] of rows.entries()) {
    let json: unknown;
    try {
      json = JSON.parse(row.line);
    } catch {
      if (index === rows.length - 1) {
        log(
          `Progress line ${String(row.number)} is incomplete (interrupted write); skipped, and its job will be sent again.`,
        );
        continue;
      }
      throw new Error(
        `Invalid progress on line ${String(row.number)}: not valid JSON.`,
      );
    }
    const parsed = progressEntrySchema.safeParse(json);
    if (!parsed.success) {
      throw new Error(
        `Invalid progress on line ${String(row.number)}: ${z.prettifyError(parsed.error)}`,
      );
    }
    entries.push(parsed.data);
  }
  return entries;
}
