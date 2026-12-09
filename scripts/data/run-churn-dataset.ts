import "dotenv/config";

import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, realpath, rename, rm } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { z } from "zod";

import { businessDate } from "../../src/shared/credit/business-date.js";
import {
  addCalendarDays,
  buildChurnDataset,
  type ChurnDatasetInput,
  type ChurnDatasetRow,
  PRD_REFERENCE_START,
} from "./build-churn-dataset.js";

const USAGE = 'Usage: pnpm data:churn-dataset -- --output "<folder>"';
const DATASET_DIRECTORY = join("data", "churn-dataset");
const FILE_NAME = "churn-dataset.csv";
const SOURCE_TRANSITION = new Date("2026-10-01");
const outputFolderSchema = z
  .string()
  .refine((folder) => folder.trim().length > 0);
const COLUMNS = [
  "clienteId",
  "dataCorte",
  "diasDesdeUltimaCompra",
  "compras90Dias",
  "compras180Dias",
  "compras365Dias",
  "variacaoFaturamentoPct",
  "ticketMedioCentavos",
  "intervaloMedioDias",
  "percentualTitulosPagosComAtraso",
  "diasMediosAtraso",
  "valorVencidoCentavos",
  "segmento",
  "uf",
  "regraMaisDe60Dias",
  "rotulo",
] as const satisfies readonly (keyof ChurnDatasetRow)[];

class IncompleteHistoryError extends Error {}
class UnsafeOutputError extends Error {}

interface RunChurnDatasetOptions {
  args: string[];
  repoRoot?: string;
  read?: () => Promise<ChurnDatasetInput>;
  print: (message: string) => void;
  printError: (message: string) => void;
}

function outputArgument(args: string[]): string | undefined {
  try {
    const { values } = parseArgs({
      args: args[0] === "--" ? args.slice(1) : args,
      options: { output: { type: "string" } },
    });
    const output = outputFolderSchema.safeParse(values.output);
    return output.success ? output.data : undefined;
  } catch {
    return undefined;
  }
}

function within(parent: string, target: string): boolean {
  const distance = relative(parent, target);
  return (
    !isAbsolute(distance) &&
    distance !== ".." &&
    !distance.startsWith(".." + sep)
  );
}

function missingPath(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function existingInfo(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (!missingPath(error)) throw error;
    return undefined;
  }
}

async function canonicalLocation(path: string): Promise<string> {
  const remaining: string[] = [];
  let ancestor = path;
  for (;;) {
    try {
      return join(await realpath(ancestor), ...remaining);
    } catch (error) {
      const parent = dirname(ancestor);
      if (!missingPath(error) || parent === ancestor) throw error;
      if ((await existingInfo(ancestor))?.isSymbolicLink())
        throw new UnsafeOutputError();
      remaining.unshift(basename(ancestor));
      ancestor = parent;
    }
  }
}

async function outputLocation(
  repoRoot: string,
  folder: string,
): Promise<string> {
  const root = resolve(repoRoot);
  const requested = resolve(root, folder);
  const inRepo = within(root, requested);
  if (inRepo && !within(join(root, DATASET_DIRECTORY), requested)) {
    throw new UnsafeOutputError();
  }

  const canonicalRoot = await realpath(root);
  const canonicalFolder = await canonicalLocation(requested);
  const ignored = join(canonicalRoot, DATASET_DIRECTORY);
  if (
    (inRepo || within(canonicalRoot, canonicalFolder)) &&
    !within(ignored, canonicalFolder)
  ) {
    throw new UnsafeOutputError();
  }
  return canonicalFolder;
}

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function readDatasetSource(): Promise<ChurnDatasetInput> {
  const { createDatabase } =
    await import("../../src/shared/database/create-database.js");
  const database = createDatabase();
  try {
    return await database.$transaction(
      async (transaction) => {
        await transaction.$executeRaw`SET TRANSACTION READ ONLY`;
        const history = await transaction.registroSincronizacao.findFirst({
          where: {
            tipo: "CARGA_HISTORICO",
            terminouEm: { not: null },
            resultado: { in: ["SUCESSO", "PARCIAL"] },
          },
          select: { id: true },
        });
        const successfulSync = {
          tipo: "SINCRONIZACAO_TITULOS",
          resultado: "SUCESSO",
          terminouEm: { not: null },
          pendencias: 0,
          erros: 0,
        } as const;
        const fullSync = await transaction.registroSincronizacao.findFirst({
          where: {
            ...successfulSync,
            relatorio: { path: ["modo"], equals: "COMPLETA" },
          },
          orderBy: { iniciouEm: "desc" },
          select: { iniciouEm: true },
        });
        if (!history || !fullSync) throw new IncompleteHistoryError();

        const unresolvedRun = await transaction.registroSincronizacao.findFirst(
          {
            where: {
              tipo: "SINCRONIZACAO_TITULOS",
              resultado: "PARCIAL",
              iniciouEm: { gte: fullSync.iniciouEm },
              terminouEm: { not: null },
              OR: [{ pendencias: { gt: 0 } }, { erros: { gt: 0 } }],
            },
            select: { id: true },
          },
        );
        const sync = await transaction.registroSincronizacao.findFirst({
          where: successfulSync,
          orderBy: { iniciouEm: "desc" },
          select: { iniciouEm: true },
        });
        if (!sync || unresolvedRun) throw new IncompleteHistoryError();

        const completedDay = addCalendarDays(businessDate(sync.iniciouEm), -1);
        const titles = await transaction.titulo.findMany({
          where: {
            emissao: { lte: new Date(completedDay) },
          },
          orderBy: { emissao: "asc" },
          select: {
            clienteId: true,
            pedidoErp: true,
            emissao: true,
            vencimento: true,
            pagamento: true,
            valorCentavos: true,
          },
        });

        const first = titles[0];
        const last = titles.at(-1);
        if (
          !first ||
          !last ||
          first.emissao >= SOURCE_TRANSITION ||
          last.emissao < SOURCE_TRANSITION
        ) {
          throw new IncompleteHistoryError();
        }

        const customers = await transaction.cliente.findMany({
          select: {
            id: true,
            segmento: true,
            uf: true,
          },
        });
        return {
          clientes: customers,
          titulos: titles.map((title) => ({
            ...title,
            emissao: dateOnly(title.emissao),
            vencimento: dateOnly(title.vencimento),
            pagamento:
              title.pagamento === null ? null : dateOnly(title.pagamento),
          })),
          coberturaInicio: dateOnly(first.emissao),
          coberturaFim: dateOnly(last.emissao),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } finally {
    await database.$disconnect();
  }
}

function csvCell(value: ChurnDatasetRow[keyof ChurnDatasetRow]): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const safe = /^\s*[=+@-]/u.test(value) ? "'" + value : value;
  return /[",\r\n]/u.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
}

async function writeCsv(
  folder: string,
  rows: readonly ChurnDatasetRow[],
): Promise<void> {
  await mkdir(folder, { recursive: true });
  if ((await realpath(folder)) !== folder) throw new UnsafeOutputError();
  const output = join(folder, FILE_NAME);
  const previous = await existingInfo(output);
  if (previous && !previous.isFile()) throw new UnsafeOutputError();

  const temporary = join(folder, "." + FILE_NAME + "-" + randomUUID() + ".tmp");
  const handle = await open(temporary, "wx", 0o600);
  try {
    try {
      const lines = [
        COLUMNS.join(","),
        ...rows.map((row) =>
          COLUMNS.map((column) =>
            column === "variacaoFaturamentoPct"
              ? (row[column]?.toFixed(2) ?? "")
              : csvCell(row[column]),
          ).join(","),
        ),
      ];
      await handle.writeFile(lines.join("\n") + "\n", "utf8");
    } finally {
      await handle.close();
    }
    await rename(temporary, output);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function runChurnDataset({
  args,
  repoRoot = fileURLToPath(new URL("../../", import.meta.url)),
  read = readDatasetSource,
  print,
  printError,
}: RunChurnDatasetOptions): Promise<number> {
  const folder = outputArgument(args);
  if (folder === undefined) {
    printError(USAGE);
    return 1;
  }

  try {
    const output = await outputLocation(repoRoot, folder);
    const source = await read();
    const { linhas, porCorte, conferenciaPrd } = buildChurnDataset(source);
    if (porCorte.length === 0) throw new IncompleteHistoryError();
    if ((await outputLocation(repoRoot, folder)) !== output) {
      throw new UnsafeOutputError();
    }
    await writeCsv(output, linhas);
    print("Rows: " + String(linhas.length));
    for (const cutoff of porCorte) {
      print(
        cutoff.dataCorte +
          ": " +
          String(cutoff.linhas) +
          " rows, " +
          String(cutoff.positivos) +
          " positive",
      );
    }
    if (conferenciaPrd) {
      if (source.coberturaInicio > PRD_REFERENCE_START) {
        print(
          "PRD reconciliation uses partial history from " +
            source.coberturaInicio +
            " (reference starts " +
            PRD_REFERENCE_START +
            ").",
        );
      }
      print(
        "PRD period: " +
          String(conferenciaPrd.clientesNoPeriodo) +
          " observed, 34 expected.",
      );
      print(
        "PRD 2026-09-30: " +
          String(conferenciaPrd.clientesEm30Setembro) +
          " observed, 11 expected.",
      );
    } else {
      print("PRD reconciliation unavailable for the observed dates.");
    }
    return 0;
  } catch (error) {
    if (error instanceof UnsafeOutputError) {
      printError(
        "Choose the ignored dataset directory or an output folder outside the repository.",
      );
    } else if (error instanceof IncompleteHistoryError) {
      printError(
        "Dataset coverage is incomplete. Verify the history load, ERP synchronization, and observed dates.",
      );
    } else {
      printError(
        "Churn dataset export failed. Check the database and output configuration.",
      );
    }
    return 1;
  }
}

const isMainModule =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  process.exitCode = await runChurnDataset({
    args: process.argv.slice(2),
    print: (message) => {
      process.stdout.write(message + "\n");
    },
    printError: (message) => {
      process.stderr.write(message + "\n");
    },
  });
}
