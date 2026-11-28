/**
 * Builds a minimal one-page PDF 1.4 with one line of text per entry, in the
 * standard Helvetica font, so the synthetic injection check can go through
 * the PDF path (approach B). Printable ASCII only; the output is the same on
 * every run.
 */
export function buildTextPdf(lines: readonly string[]): Uint8Array {
  for (const line of lines) {
    if (!/^[\x20-\x7e]*$/.test(line)) {
      throw new Error("The synthetic PDF accepts printable ASCII only.");
    }
  }
  const escaped = lines.map((line) => line.replace(/[\\()]/g, "\\$&"));
  const content = [
    "BT",
    "/F1 8 Tf",
    "12 TL",
    "40 800 Td",
    ...escaped.map((line) => `(${line}) Tj T*`),
    "ET",
  ].join("\n");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${String(index + 1)} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
