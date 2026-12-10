// IA-05: measures the production triage flow (classification, extraction, and
// customer lookups) on the sample PDFs, with a cold cache. Dry run by default;
// calls the API only with --execute and ANTHROPIC_API_KEY in the environment
// (this script reads no .env file).
// Usage: pnpm exec tsx scripts/agent-spike/measure-triage.ts [--execute] [--materials <dir>]
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { measureTriage, summarizeRuns } from "./triage-measurement.js";

const referenceSchema = z.object({
  clientes: z.array(
    z.object({
      codigo: z.string(),
      razao_social: z.string(),
      cnpj: z.string(),
      cidade: z.string(),
      uf: z.string().length(2).nullable(),
      situacao: z.enum(["ATIVO", "BLOQUEADO", "INATIVO"]),
    }),
  ),
});

const { values } = parseArgs({
  options: {
    execute: { type: "boolean", default: false },
    materials: {
      type: "string",
      default: resolve("..", "materiais-distrilux"),
    },
  },
});

const apiKey = process.env.ANTHROPIC_API_KEY;
if (values.execute && !apiKey) {
  throw new Error("Set ANTHROPIC_API_KEY in the environment to use --execute.");
}

const documents: Buffer[] = [];
for (const folder of ["pedidos", "contratos"]) {
  const directory = join(values.materials, folder);
  const names = (await readdir(directory))
    .filter((name) => name.toLowerCase().endsWith(".pdf"))
    .sort();
  for (const name of names) {
    documents.push(await readFile(join(directory, name)));
  }
}
const { clientes } = referenceSchema.parse(
  JSON.parse(
    await readFile(join(values.materials, "referencia-clientes.json"), "utf8"),
  ),
);

const runs = await measureTriage({
  execute: values.execute,
  documents,
  customers: clientes,
  // The dry run never calls the client, so it needs no real key.
  client: new Anthropic({ apiKey: apiKey ?? "dry-run" }),
  model: process.env.TRIAGE_MODEL ?? "claude-haiku-5-5",
  fallbackModel: process.env.TRIAGE_FALLBACK_MODEL ?? "claude-sonnet-5-5",
  log: (line) => {
    console.log(line);
  },
});

if (runs.length > 0) {
  console.table([
    { group: "all", ...summarizeRuns(runs) },
    ...["PEDIDO", "CONTRATO"].map((tipo) => ({
      group: tipo,
      ...summarizeRuns(runs.filter((run) => run.tipo === tipo)),
    })),
  ]);
}
