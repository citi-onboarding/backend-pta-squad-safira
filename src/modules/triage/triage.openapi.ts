import type { ZodType } from "zod";

import { openApiRegistry } from "../../shared/http/openapi.js";

import {
  triageCustomerNotFoundProblemSchema,
  triageDiscardConflictSchema,
  triageDownloadProblemSchema,
  triageIdSchema,
  triageNotFoundProblemSchema,
  triagePdfSchema,
  triageProblemSchema,
  triageResultSchema,
  triageSelectCustomerSchema,
  triageSelectionConflictSchema,
  triageUnavailableProblemSchema,
  triageUploadSchema,
  triageValidationProblemSchema,
} from "./triage.schemas.js";

function problemResponse(description: string, schema: ZodType) {
  return { description, content: { "application/problem+json": { schema } } };
}

const accessResponses = {
  401: problemResponse("A valid session is required.", triageProblemSchema),
  403: problemResponse(
    "Only users with the VENDEDOR or GERENTE role may access triage.",
    triageProblemSchema,
  ),
};

const documentResponses = {
  400: problemResponse("Invalid document ID.", triageValidationProblemSchema),
  ...accessResponses,
  404: problemResponse(
    "The document does not exist or is not visible to the viewer.",
    triageNotFoundProblemSchema,
  ),
};
const customerNotFound = problemResponse(
  "The referenced customer does not exist.",
  triageCustomerNotFoundProblemSchema,
);
const resultContent = {
  "application/json": { schema: triageResultSchema },
};

openApiRegistry.registerPath({
  method: "post",
  path: "/triagem",
  tags: ["Triage"],
  summary: "Triage a PDF document",
  description:
    "Records document triage with an optional indicated customer. A rejected or unreadable file still creates an ERRO result. Triage accepts PDFs of up to 5 MB and three pages.",
  request: {
    body: {
      required: true,
      content: { "multipart/form-data": { schema: triageUploadSchema } },
    },
  },
  responses: {
    201: { description: "Triage recorded.", content: resultContent },
    400: problemResponse(
      "Invalid upload fields.",
      triageValidationProblemSchema,
    ),
    ...accessResponses,
    422: customerNotFound,
    503: problemResponse(
      "No model API key is configured.",
      triageUnavailableProblemSchema,
    ),
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/triagem/{id}",
  tags: ["Triage"],
  summary: "Open a document triage result",
  description: "The uploader and managers can view the triage result.",
  request: { params: triageIdSchema },
  responses: {
    200: { description: "Triage result.", content: resultContent },
    ...documentResponses,
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/triagem/{id}/arquivo",
  tags: ["Triage"],
  summary: "Download the stored PDF",
  description: "The uploader and managers can view the file.",
  request: { params: triageIdSchema },
  responses: {
    200: {
      description: "Stored PDF served inline.",
      content: { "application/pdf": { schema: triagePdfSchema } },
      headers: {
        "Content-Disposition": {
          description: "Displays the PDF inline.",
          schema: { type: "string", example: "inline" },
        },
      },
    },
    ...documentResponses,
    404: problemResponse(
      "The document is missing or hidden (TRIAGEM_NAO_ENCONTRADA), or its PDF was not stored (ARQUIVO_NAO_GUARDADO).",
      triageDownloadProblemSchema,
    ),
  },
});

openApiRegistry.registerPath({
  method: "put",
  path: "/triagem/{id}/cliente",
  tags: ["Triage"],
  summary: "Choose the document customer",
  description:
    "The uploader and managers can choose the customer while the document is AGUARDANDO_CONFIRMACAO.",
  request: {
    params: triageIdSchema,
    body: {
      required: true,
      content: { "application/json": { schema: triageSelectCustomerSchema } },
    },
  },
  responses: {
    200: { description: "Customer selected.", content: resultContent },
    ...documentResponses,
    400: problemResponse(
      "Invalid document ID or selection body.",
      triageValidationProblemSchema,
    ),
    409: problemResponse(
      "The document is confirmed, discarded, or in ERRO.",
      triageSelectionConflictSchema,
    ),
    422: customerNotFound,
  },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/triagem/{id}/descartar",
  tags: ["Triage"],
  summary: "Discard a document triage",
  description:
    "The uploader and managers can discard a document in AGUARDANDO_CONFIRMACAO or ERRO.",
  request: { params: triageIdSchema },
  responses: {
    200: { description: "Triage discarded.", content: resultContent },
    ...documentResponses,
    409: problemResponse(
      "The document is already confirmed or discarded.",
      triageDiscardConflictSchema,
    ),
  },
});
