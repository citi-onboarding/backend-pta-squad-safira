import assert from "node:assert/strict";

import type { TriageModelClient } from "./triage.service.js";

export type FakeModelReply = Awaited<
  ReturnType<TriageModelClient["messages"]["create"]>
>;

export function modelOutput(value: unknown): FakeModelReply {
  return {
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify(value) }],
  };
}

export function generatedPdf(pageCount: number, sizeInBytes?: number): Buffer {
  const pages = Array.from(
    { length: pageCount },
    (_, index) => `${String(index + 3)} 0 R`,
  );
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.join(" ")}] /Count ${String(pageCount)} >>`,
    ...pages.map(
      () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>",
    ),
  ];
  let pdf = "%PDF-1.4\n";
  const entries = ["0000000000 65535 f "];
  for (const [index, object] of objects.entries()) {
    entries.push(`${String(pdf.length).padStart(10, "0")} 00000 n `);
    pdf += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
  }

  const trailer = (xref: number) =>
    [
      "xref",
      `0 ${String(entries.length)}`,
      ...entries,
      "trailer",
      `<< /Size ${String(entries.length)} /Root 1 0 R >>`,
      "startxref",
      String(xref).padStart(10, "0"),
      "%%EOF",
      "",
    ].join("\n");

  if (sizeInBytes !== undefined) {
    const padding = sizeInBytes - pdf.length - trailer(pdf.length).length;
    assert(
      padding >= 2,
      "The PDF and padding comment must fit the requested size",
    );
    pdf += `%${" ".repeat(padding - 2)}\n`;
  }
  return Buffer.from(pdf + trailer(pdf.length), "ascii");
}
