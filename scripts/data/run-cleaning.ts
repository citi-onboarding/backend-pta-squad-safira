import { pathToFileURL } from "node:url";

import {
  cleanSpreadsheets,
  type FileSummary,
  summarizeCleaning,
} from "./clean-spreadsheets.js";
import {
  MissingColumnError,
  MissingFileError,
  readSpreadsheets,
} from "./read-spreadsheets.js";

// Command: pnpm data:clean -- --input "<folder with the three files>".
// Reads the spreadsheets, never changes them, writes nothing, and prints
// counts only: no names, CNPJs, codes, or values (DATA-03).

const USAGE =
  'Usage: pnpm data:clean -- --input "<folder with Clientes - Comercial.xlsx, Pedidos 2025-2026 - Comercial.xlsx, and titulos.csv>"';

export interface RunCleaningOptions {
  args: string[];
  /** Receives every line the command prints. Never receives cell values. */
  write: (line: string) => void;
}

function inputFolder(args: string[]): string | null {
  const index = args.indexOf("--input");
  const folder = index === -1 ? undefined : args[index + 1];
  return folder === undefined || folder.startsWith("--") ? null : folder;
}

function countsLine(label: string, counts: Partial<Record<string, number>>) {
  const entries = Object.entries(counts)
    .filter((entry): entry is [string, number] => entry[1] !== undefined)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([reason, count]) => `${reason} ${String(count)}`);
  return `  ${label}: ${entries.length === 0 ? "none" : entries.join("; ")}`;
}

function summaryLines(summary: FileSummary): string[] {
  return [
    summary.arquivo,
    `  read: ${String(summary.lidas)} (blank rows skipped: ${String(summary.emBranco)})`,
    `  clean: ${String(summary.limpas)} (corrected: ${String(summary.corrigidas)})`,
    `  discarded: ${String(summary.descartadas)}`,
    `  pending: ${String(summary.pendentes)}`,
    countsLine("corrections", summary.correcoes),
    countsLine("discards", summary.descartes),
    countsLine("pending reasons", summary.pendencias),
  ];
}

function closes(summary: FileSummary): boolean {
  return (
    summary.lidas === summary.limpas + summary.descartadas + summary.pendentes
  );
}

export async function runCleaning({
  args,
  write,
}: RunCleaningOptions): Promise<number> {
  const folder = inputFolder(args);
  if (folder === null) {
    write("Missing the --input folder.");
    write(USAGE);
    return 1;
  }

  try {
    const sheets = await readSpreadsheets(folder);
    const summaries = summarizeCleaning(sheets, cleanSpreadsheets(sheets));
    for (const summary of summaries) {
      for (const line of summaryLines(summary)) write(line);
    }
    const open = summaries.filter((summary) => !closes(summary));
    if (open.length > 0) {
      // A rule lost or repeated a row: fail loudly instead of loading it.
      write(
        `The count does not close (read ≠ clean + discarded + pending) in: ${open.map((summary) => summary.arquivo).join(", ")}.`,
      );
      return 1;
    }
    write("Every file's count closes. Nothing was written.");
    return 0;
  } catch (error) {
    if (
      error instanceof MissingFileError ||
      error instanceof MissingColumnError
    ) {
      write(error.message);
      return 1;
    }
    throw error;
  }
}

const isMainModule =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  process.exitCode = await runCleaning({
    args: process.argv.slice(2),
    write: (line) => {
      process.stdout.write(`${line}\n`);
    },
  });
}
