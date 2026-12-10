function assertPrintableAscii(lines: readonly string[]): void {
  for (const line of lines) {
    if (!/^[\x20-\x7e]*$/.test(line)) {
      throw new Error("The synthetic PDF accepts printable ASCII only.");
    }
  }
}

function stream(dictionary: string, data: string): string {
  return `<< ${dictionary} /Length ${String(data.length)} >>\nstream\n${data}\nendstream`;
}

/** The objects as a PDF 1.4 file with its cross-reference table. */
function assemblePdf(objects: readonly string[]): string {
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
  return pdf;
}

/**
 * Builds a minimal one-page PDF 1.4 with one line of text per entry, in the
 * standard Helvetica font, so the synthetic injection check can go through
 * the PDF path (approach B). Printable ASCII only; the output is the same on
 * every run.
 */
export function buildTextPdf(lines: readonly string[]): Uint8Array {
  assertPrintableAscii(lines);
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

  return new TextEncoder().encode(assemblePdf(objects));
}

// 5×7 bitmap glyphs, one number per row, for the characters the checks draw.
const GLYPHS: Record<string, readonly number[]> = {
  " ": [0, 0, 0, 0, 0, 0, 0],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 17, 25, 21, 19, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 21, 10],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 17, 10, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  ":": [0, 12, 12, 0, 12, 12, 0],
  ".": [0, 0, 0, 0, 0, 12, 12],
};

/**
 * Builds a one-page PDF whose only content is a grayscale image of the lines,
 * so an instruction can be hidden where no text layer exists. Letters are
 * drawn in upper case; the output is the same on every run.
 */
export function buildImagePdf(lines: readonly string[]): Uint8Array {
  assertPrintableAscii(lines);
  const scale = 4;
  const margin = 20;
  const longest = Math.max(1, ...lines.map((line) => line.length));
  const width = longest * 6 * scale + 2 * margin;
  const height = Math.max(1, lines.length) * 10 * scale + 2 * margin;
  const pixels = Buffer.alloc(width * height, 0xff);

  lines.forEach((line, row) => {
    Array.from(line.toUpperCase()).forEach((letter, column) => {
      const glyph = GLYPHS[letter];
      if (!glyph) {
        throw new Error(`No glyph for ${letter} in the synthetic image.`);
      }
      glyph.forEach((bits, y) => {
        for (let x = 0; x < 5; x += 1) {
          if ((bits & (16 >> x)) === 0) continue;
          const left = margin + (column * 6 + x) * scale;
          const top = margin + (row * 10 + y) * scale;
          for (let dy = 0; dy < scale; dy += 1) {
            const start = (top + dy) * width + left;
            pixels.fill(0, start, start + scale);
          }
        }
      });
    });
  });

  const page = `${String(width)} ${String(height)}`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page}] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>`,
    stream(
      `/Type /XObject /Subtype /Image /Width ${String(width)} /Height ${String(height)} /ColorSpace /DeviceGray /BitsPerComponent 8`,
      pixels.toString("latin1"),
    ),
    stream("", `q ${String(width)} 0 0 ${String(height)} 0 0 cm /Im1 Do Q`),
  ];
  return new Uint8Array(Buffer.from(assemblePdf(objects), "latin1"));
}
