import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { MissingFileError } from "../read-spreadsheets.js";
import { runLoad } from "../run-load.js";
import { orderRow, sheetsOf } from "./spreadsheet-fixtures.js";

describe("history load command", () => {
  it("registers the data:load command", () => {
    const packageJson = new URL("../../../package.json", import.meta.url);
    const manifest = JSON.parse(readFileSync(packageJson, "utf8")) as {
      scripts: Record<string, string>;
    };

    expect(manifest.scripts).toHaveProperty(
      "data:load",
      expect.stringMatching(/scripts\/data\/run-load\.ts$/),
    );
  });

  it("fails before reading or loading when the input argument is missing", async () => {
    const readSheets = vi.fn(() => Promise.resolve(sheetsOf({})));
    const load = vi.fn(() =>
      Promise.reject(new Error("Unexpected load call.")),
    );
    const print = vi.fn();
    const printError = vi.fn();

    await expect(
      runLoad({ args: [], readSheets, load, print, printError }),
    ).resolves.toBe(1);
    expect(readSheets).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(expect.stringContaining("--input"));
  });

  it("reports a missing file without loading history", async () => {
    const readSheets = vi.fn(() =>
      Promise.reject(new MissingFileError("titulos.csv")),
    );
    const load = vi.fn(() =>
      Promise.reject(new Error("Unexpected load call.")),
    );
    const printError = vi.fn();

    await expect(
      runLoad({
        args: ["--", "--input", "fake-folder"],
        readSheets,
        load,
        print: vi.fn(),
        printError,
      }),
    ).resolves.toBe(1);

    expect(readSheets).toHaveBeenCalledExactlyOnceWith("fake-folder");
    expect(load).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(
      expect.stringContaining("titulos.csv"),
    );
  });

  it("prints per-file and overall counts without exposing original cells", async () => {
    const original = "Fictitious Customer Private Cell";
    const sheets = sheetsOf({ pedidos: [orderRow({ Cliente: original })] });
    const readSheets = vi.fn(() => Promise.resolve(sheets));
    const counts = {
      lidas: 1,
      carregadas: 0,
      corrigidas: 0,
      descartadas: 0,
      pendentes: 1,
    };
    const load = vi.fn(() =>
      Promise.resolve({
        totais: counts,
        arquivos: [
          {
            arquivo: sheets.pedidos.file,
            ...counts,
            pendencias: [
              { celulas: { Cliente: { kind: "text", value: original } } },
            ],
          },
        ],
      }),
    );
    const print = vi.fn();
    const printError = vi.fn();

    await expect(
      runLoad({
        args: ["--input", "fake-folder"],
        readSheets,
        load,
        print,
        printError,
      }),
    ).resolves.toBe(0);

    expect(load).toHaveBeenCalledExactlyOnceWith(sheets);
    const output = print.mock.calls.flat().join("\n");
    expect(output).toContain(sheets.pedidos.file);
    expect(output).toMatch(/read:\s*1/i);
    expect(output).toMatch(/loaded:\s*0/i);
    expect(output).toMatch(/pending:\s*1/i);
    expect(output).not.toContain(original);
    expect(printError).not.toHaveBeenCalled();
  });

  it("keeps external failure details out of the terminal", async () => {
    const privateDetail = "private original customer cell";
    const load = vi.fn(() => Promise.reject(new Error(privateDetail)));
    const print = vi.fn();
    const printError = vi.fn();

    await expect(
      runLoad({
        args: ["--input", "fake-folder"],
        readSheets: () => Promise.resolve(sheetsOf({})),
        load,
        print,
        printError,
      }),
    ).resolves.toBe(1);
    expect(printError).toHaveBeenCalled();
    expect(
      [...print.mock.calls, ...printError.mock.calls].flat().join("\n"),
    ).not.toContain(privateDetail);
  });
});
