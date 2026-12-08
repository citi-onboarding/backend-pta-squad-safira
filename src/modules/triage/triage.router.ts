import { posix } from "node:path";

import { Router } from "express";
import type {
  Request,
  RequestHandler,
  Response,
  Router as ExpressRouter,
} from "express";
import multer from "multer";

import { HttpProblem } from "../../shared/http/problem.js";
import { requireRole } from "../../shared/http/require-role.js";
import { MAX_TRIAGE_FILE_BYTES } from "./document-storage.js";
import {
  triageIdSchema,
  triageResultSchema,
  triageSelectCustomerSchema,
  triageUploadSchema,
} from "./triage.schemas.js";
import type { createTriageService } from "./triage.service.js";
import "./triage.openapi.js";

type TriageService = ReturnType<typeof createTriageService>;
type Upload = Parameters<TriageService["submit"]>[0];

const uploadFields = triageUploadSchema.omit({ arquivo: true });
const receiveFile = multer({
  storage: multer.memoryStorage(),
  // Busboy accepts a file of exactly fileSize bytes and stops at the next one.
  limits: { fileSize: MAX_TRIAGE_FILE_BYTES, files: 1, fields: 1 },
}).single("arquivo");

function originalFilename(filename: string): string {
  return posix.basename(filename.replace(/\\/g, "/"));
}

function readMultipart(request: Request, response: Response): Promise<Upload> {
  return new Promise((resolve, reject) => {
    receiveFile(request, response, (error: unknown) => {
      if (
        error instanceof multer.MulterError &&
        error.code === "LIMIT_FILE_SIZE" &&
        error.field === "arquivo" &&
        "filename" in error &&
        typeof error.filename === "string"
      ) {
        // Fields sent before the file are already parsed and must be valid.
        const parsed = uploadFields.safeParse(request.body ?? {});
        if (!parsed.success) {
          reject(parsed.error);
          return;
        }
        resolve({
          filename: originalFilename(error.filename),
          bytes: null,
          clienteId: parsed.data.clienteId,
        });
        return;
      }
      if (error) {
        reject(
          new HttpProblem(400, "Bad Request", "Invalid multipart upload."),
        );
        return;
      }
      try {
        const file = request.file;
        if (!file) {
          reject(
            new HttpProblem(
              400,
              "Bad Request",
              "The arquivo field is required.",
            ),
          );
          return;
        }
        const fields = uploadFields.parse(request.body ?? {});
        const { arquivo, clienteId } = triageUploadSchema.parse({
          ...fields,
          arquivo: file.buffer,
        });
        resolve({
          filename: originalFilename(file.originalname),
          bytes: arquivo,
          clienteId,
        });
      } catch (validationError) {
        reject(
          validationError instanceof Error
            ? validationError
            : new Error("Failed to validate the multipart upload."),
        );
      }
    });
  });
}

function viewerOf(request: Request) {
  if (request.user) return request.user;
  throw new HttpProblem(401, "Unauthorized", "A valid session is required.");
}

function sendResult(response: Response, value: unknown, status = 200) {
  const result = triageResultSchema.safeParse(value);
  if (!result.success) throw new Error("Invalid document triage response.");
  response.status(status).json(result.data);
}

export function createTriageRouter({
  authenticate,
  triageService,
}: {
  authenticate: RequestHandler;
  triageService: TriageService;
}): ExpressRouter {
  const router = Router();
  router.use(authenticate, requireRole("VENDEDOR", "GERENTE"));

  router.post("/", async (request, response) => {
    triageService.requireModel();
    const upload = await readMultipart(request, response);
    sendResult(
      response,
      await triageService.submit(upload, viewerOf(request)),
      201,
    );
  });

  router.get("/:id", async (request, response) => {
    const { id } = triageIdSchema.parse(request.params);
    sendResult(response, await triageService.get(id, viewerOf(request)));
  });

  router.get("/:id/arquivo", async (request, response) => {
    const { id } = triageIdSchema.parse(request.params);
    const file = await triageService.getFile(id, viewerOf(request));
    response
      .set("Content-Disposition", "inline")
      .type("application/pdf")
      .send(file);
  });

  router.put("/:id/cliente", async (request, response) => {
    const { id } = triageIdSchema.parse(request.params);
    const { clienteId } = triageSelectCustomerSchema.parse(request.body);
    sendResult(
      response,
      await triageService.selectCustomer(id, clienteId, viewerOf(request)),
    );
  });

  router.post("/:id/descartar", async (request, response) => {
    const { id } = triageIdSchema.parse(request.params);
    sendResult(response, await triageService.discard(id, viewerOf(request)));
  });

  return router;
}
