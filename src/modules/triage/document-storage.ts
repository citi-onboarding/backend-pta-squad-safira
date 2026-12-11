import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { getResolvedPDFJS } from "unpdf";

import { triageIdSchema } from "./triage.schemas.js";

export const MAX_TRIAGE_FILE_BYTES = 5_242_880;
const maxPdfPages = 3;
const pdfHeader = Buffer.from("%PDF-", "ascii");

async function countPdfPages(bytes: Buffer): Promise<number | null> {
  const { getDocument } = await getResolvedPDFJS();
  const loadingTask = getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
  });

  try {
    const pdf = await loadingTask.promise;
    return pdf.numPages;
  } catch {
    return null;
  } finally {
    await loadingTask.destroy();
  }
}

export function createDocumentStorage(uploadDirectory: string) {
  const directory = resolve(uploadDirectory);

  function pathFor(documentId: string): string {
    const { id } = triageIdSchema.parse({ id: documentId });
    return join(directory, `${id}.pdf`);
  }

  return {
    async store(documentId: string, bytes: Buffer) {
      if (bytes.length > MAX_TRIAGE_FILE_BYTES) return "FILE_TOO_LARGE";
      if (!bytes.subarray(0, pdfHeader.length).equals(pdfHeader)) {
        return "INVALID_PDF";
      }

      const pageCount = await countPdfPages(bytes);
      if (pageCount === null) return "INVALID_PDF";

      const path = pathFor(documentId);
      await mkdir(directory, { recursive: true });
      const temporaryPath = join(directory, `.${randomUUID()}.tmp`);
      try {
        await writeFile(temporaryPath, bytes, { flag: "wx", mode: 0o600 });
        await rename(temporaryPath, path);
      } finally {
        await rm(temporaryPath, { force: true });
      }

      return pageCount > maxPdfPages ? "TOO_MANY_PAGES" : "READABLE";
    },

    async read(documentId: string): Promise<Buffer | null> {
      const path = pathFor(documentId);
      try {
        return await readFile(path);
      } catch (error) {
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === "ENOENT"
        ) {
          return null;
        }
        throw error;
      }
    },

    async remove(documentId: string): Promise<void> {
      await rm(pathFor(documentId), { force: true });
    },
  };
}
