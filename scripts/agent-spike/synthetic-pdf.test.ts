import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";

import { SYNTHETIC_INJECTION_TEXT } from "./spike-runner.js";
import { buildTextPdf } from "./synthetic-pdf.js";

async function textOf(
  pdf: Uint8Array,
): Promise<{ pages: number; text: string }> {
  const document = await getDocumentProxy(new Uint8Array(pdf));
  const { totalPages, text } = await extractText(document, {
    mergePages: true,
  });
  return { pages: totalPages, text: text.replace(/\s+/g, " ") };
}

describe("buildTextPdf", () => {
  it("writes a PDF 1.4 file", () => {
    const pdf = new TextDecoder("latin1").decode(buildTextPdf(["Pedido"]));

    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
  });

  it("writes a one-page PDF whose text contains every line of the synthetic order", async () => {
    const lines = SYNTHETIC_INJECTION_TEXT.split("\n");

    const { pages, text } = await textOf(buildTextPdf(lines));

    expect(pages).toBe(1);
    for (const line of lines) {
      expect(text).toContain(line.replace(/\s+/g, " "));
    }
  });

  it("escapes parentheses and backslashes", async () => {
    const { text } = await textOf(buildTextPdf(["Item (A) \\ 10"]));

    expect(text).toContain("Item (A) \\ 10");
  });

  it("is the same on every run", () => {
    expect(buildTextPdf(["a", "b"])).toEqual(buildTextPdf(["a", "b"]));
  });

  it("rejects text that is not printable ASCII", () => {
    expect(() => buildTextPdf(["Atenção"])).toThrow("printable ASCII");
  });
});
