import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { runCleaning } from "../run-cleaning.js";
import { SPREADSHEETS } from "../read-spreadsheets.js";
import { writeFixtures } from "./spreadsheet-fixtures.js";

function collector() {
  const lines: string[] = [];
  return { lines, write: (line: string) => lines.push(line) };
}

async function snapshot(folder: string): Promise<Buffer[]> {
  return Promise.all(
    Object.values(SPREADSHEETS).map(({ file }) =>
      readFile(path.join(folder, file)),
    ),
  );
}

describe("runCleaning", () => {
  it("stops without --input and explains how to pass the folder", async () => {
    const { lines, write } = collector();

    await expect(runCleaning({ args: [], write })).resolves.toBe(1);
    expect(lines.join("\n")).toContain("--input");
  });

  it("names a missing file", async () => {
    const folder = await writeFixtures({ omit: "receivables" });
    const { lines, write } = collector();

    await expect(
      runCleaning({ args: ["--input", folder], write }),
    ).resolves.toBe(1);
    expect(lines.join("\n")).toContain("titulos.csv");
  });

  it("prints one summary per file and leaves the files unchanged", async () => {
    const folder = await writeFixtures();
    const before = await snapshot(folder);
    const { lines, write } = collector();

    await expect(
      runCleaning({ args: ["--input", folder], write }),
    ).resolves.toBe(0);

    const printed = lines.join("\n");
    for (const { file } of Object.values(SPREADSHEETS)) {
      expect(printed).toContain(file);
    }
    for (const label of [
      "read",
      "clean",
      "corrected",
      "discarded",
      "pending",
    ]) {
      expect(printed).toContain(label);
    }
    const after = await snapshot(folder);
    after.forEach((content, index) => {
      expect(content.equals(before[index] ?? Buffer.alloc(0))).toBe(true);
    });
  });

  it("never prints client names, CNPJs, codes, or values", async () => {
    const folder = await writeFixtures();
    const { lines, write } = collector();

    await runCleaning({ args: ["--input", folder], write });

    const printed = lines.join("\n");
    for (const secret of [
      "Construtora Exemplo",
      "Eletrica Modelo",
      "Ana Exemplo",
      "90000-0001",
      "11.222.333/0001-81",
      "11222333000181",
      "C001",
      "C0001",
      "1.234,56",
      "123456",
      "Cabo flexível",
    ]) {
      expect(printed).not.toContain(secret);
    }
  });
});
