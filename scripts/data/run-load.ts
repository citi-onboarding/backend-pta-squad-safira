import "dotenv/config";

import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import {
  createErpClient,
  ErpRecusouError,
} from "../../src/shared/erp/erp-client.service.js";
import { createLogger } from "../../src/shared/logging/logger.js";
import { type HistoryCounts, loadHistory } from "./load-history.js";
import {
  MissingColumnError,
  MissingFileError,
  readSpreadsheets,
  type Spreadsheets,
} from "./read-spreadsheets.js";

const USAGE = 'Usage: pnpm data:load -- --input "<folder>"';

interface HistorySummary {
  totais: HistoryCounts;
  arquivos: (HistoryCounts & { arquivo: string })[];
}

interface RunLoadOptions {
  args: string[];
  readSheets?: typeof readSpreadsheets;
  load?: (sheets: Spreadsheets) => Promise<HistorySummary>;
  print: (message: string) => void;
  printError: (message: string) => void;
}

function inputFolder(args: string[]): string | undefined {
  try {
    const { values } = parseArgs({
      args: args[0] === "--" ? args.slice(1) : args,
      options: { input: { type: "string" } },
    });
    return values.input?.trim() ? values.input : undefined;
  } catch {
    return undefined;
  }
}

async function loadFromEnvironment(spreadsheets: Spreadsheets) {
  const [{ createDatabase }, { env }] = await Promise.all([
    import("../../src/shared/database/create-database.js"),
    import("../../src/shared/config/env.js"),
  ]);
  const erp = createErpClient({
    baseUrl: env.ERP_API_URL,
    apiKey: env.ERP_API_KEY,
    logger: createLogger({ LOG_LEVEL: "silent" }),
  });
  const database = createDatabase();
  try {
    return await loadHistory({
      database,
      spreadsheets,
      findErpOrder: async (number) => {
        try {
          return await erp.consultarPedido(number);
        } catch (error) {
          if (error instanceof ErpRecusouError && error.erpStatus === 404)
            return null;
          throw error;
        }
      },
    });
  } finally {
    await database.$disconnect();
  }
}

function printCounts(
  label: string,
  counts: HistoryCounts,
  print: RunLoadOptions["print"],
) {
  print(label);
  print(`  read: ${String(counts.lidas)}`);
  print(`  loaded: ${String(counts.carregadas)}`);
  print(`  corrected: ${String(counts.corrigidas)}`);
  print(`  discarded: ${String(counts.descartadas)}`);
  print(`  pending: ${String(counts.pendentes)}`);
}

export async function runLoad({
  args,
  readSheets = readSpreadsheets,
  load = loadFromEnvironment,
  print,
  printError,
}: RunLoadOptions): Promise<number> {
  const folder = inputFolder(args);
  if (folder === undefined) {
    printError(USAGE);
    return 1;
  }

  try {
    const sheets = await readSheets(folder);
    const { arquivos, totais } = await load(sheets);
    for (const file of arquivos) printCounts(file.arquivo, file, print);
    printCounts("Total", totais, print);
    print("Read = loaded + discarded + pending.");
    return 0;
  } catch (error) {
    if (
      error instanceof MissingFileError ||
      error instanceof MissingColumnError
    ) {
      printError(error.message);
    } else {
      printError(
        "Historical load failed. Check the database and ERP configuration.",
      );
    }
    return 1;
  }
}

const isMainModule =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  process.exitCode = await runLoad({
    args: process.argv.slice(2),
    print: (message) => {
      process.stdout.write(`${message}\n`);
    },
    printError: (message) => {
      process.stderr.write(`${message}\n`);
    },
  });
}
