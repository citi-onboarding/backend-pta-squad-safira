import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createDocumentStorage } from "./document-storage.js";

const maxPdfBytes = 5_242_880;
const documentId = "10000000-0000-4000-8000-000000000001";

function pdfWithPages(pageCount: number, sizeInBytes?: number): Buffer {
  const pageRefs = Array.from(
    { length: pageCount },
    (_, index) => `${index + 3} 0 R`,
  );
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageRefs.join(" ")}] /Count ${pageCount} >>`,
    ...pageRefs.map(
      () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>",
    ),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [index, body] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  }

  const trailer = (xref: number) =>
    [
      "xref",
      `0 ${objects.length + 1}`,
      "0000000000 65535 f ",
      ...offsets.map(
        (offset) => `${String(offset).padStart(10, "0")} 00000 n `,
      ),
      "trailer",
      `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
      "startxref",
      String(xref).padStart(10, "0"),
      "%%EOF",
      "",
    ].join("\n");

  if (sizeInBytes !== undefined) {
    const paddingBytes = sizeInBytes - pdf.length - trailer(pdf.length).length;
    assert(paddingBytes >= 2, "The target size must fit the PDF and a comment");
    // A comment before the table preserves the object offsets and PDF content.
    pdf += `%${" ".repeat(paddingBytes - 2)}\n`;
  }
  return Buffer.from(pdf + trailer(pdf.length), "ascii");
}

describe("document storage for triage", () => {
  let reviewDirectory: string;
  let storedPdfPath: string;
  let storage: ReturnType<typeof createDocumentStorage>;

  beforeEach(async () => {
    reviewDirectory = await mkdtemp(join(tmpdir(), "triage-storage-"));
    const uploadsDirectory = join(reviewDirectory, "uploads");
    storedPdfPath = join(uploadsDirectory, `${documentId}.pdf`);
    storage = createDocumentStorage(uploadsDirectory);
  });

  afterEach(async () => {
    await rm(reviewDirectory, { recursive: true, force: true });
  });

  it.each([1, 3])(
    "stores a readable %i-page PDF under its document ID",
    async (pageCount) => {
      const bytes = pdfWithPages(pageCount);

      await expect(storage.store(documentId, bytes)).resolves.toBe("READABLE");
      await expect(readFile(storedPdfPath)).resolves.toEqual(bytes);
      await expect(storage.read(documentId)).resolves.toEqual(bytes);
    },
  );

  it("accepts a PDF exactly at the byte limit", async () => {
    const bytes = pdfWithPages(1, maxPdfBytes);
    expect(bytes).toHaveLength(maxPdfBytes);

    await expect(storage.store(documentId, bytes)).resolves.toBe("READABLE");
    const stored = await storage.read(documentId);
    expect(stored?.equals(bytes)).toBe(true);
  });

  it("rejects a PDF one byte above the limit without storing it", async () => {
    const bytes = pdfWithPages(1, maxPdfBytes + 1);
    expect(bytes).toHaveLength(maxPdfBytes + 1);

    await expect(storage.store(documentId, bytes)).resolves.toBe(
      "FILE_TOO_LARGE",
    );
    await expect(storage.read(documentId)).resolves.toBeNull();
    expect(existsSync(storedPdfPath)).toBe(false);
  });

  it("keeps a valid four-page PDF available for manual review", async () => {
    const bytes = pdfWithPages(4);

    await expect(storage.store(documentId, bytes)).resolves.toBe(
      "TOO_MANY_PAGES",
    );
    await expect(readFile(storedPdfPath)).resolves.toEqual(bytes);
    await expect(storage.read(documentId)).resolves.toEqual(bytes);
  });

  it("rejects non-PDF bytes without storing them", async () => {
    await expect(
      storage.store(documentId, Buffer.from("Plain text")),
    ).resolves.toBe("INVALID_PDF");
    await expect(storage.read(documentId)).resolves.toBeNull();
    expect(existsSync(storedPdfPath)).toBe(false);
  });

  it("requires the PDF header at the start of the file", async () => {
    const bytes = Buffer.concat([Buffer.from(" "), pdfWithPages(1)]);

    await expect(storage.store(documentId, bytes)).resolves.toBe("INVALID_PDF");
    await expect(storage.read(documentId)).resolves.toBeNull();
    expect(existsSync(storedPdfPath)).toBe(false);
  });

  it("rejects a corrupt file with a PDF header without storing it", async () => {
    const bytes = Buffer.from("%PDF-1.4\nInvalid document body\n");

    await expect(storage.store(documentId, bytes)).resolves.toBe("INVALID_PDF");
    await expect(storage.read(documentId)).resolves.toBeNull();
    expect(existsSync(storedPdfPath)).toBe(false);
  });

  it("reports no stored file for a document without an upload", async () => {
    await expect(storage.read(documentId)).resolves.toBeNull();
  });
});
