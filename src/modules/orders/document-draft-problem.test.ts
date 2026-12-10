import { expect, it, vi } from "vitest";

import { OPEN_DRAFT_PROBLEM_TYPES } from "./orders.schemas.js";
import { documentDraftProblem } from "./orders.service.js";

vi.mock("./orders.schemas.js", async (importOriginal) => {
  const schemas = await importOriginal<typeof import("./orders.schemas.js")>();
  return {
    ...schemas,
    OPEN_DRAFT_PROBLEM_TYPES: {
      ...schemas.OPEN_DRAFT_PROBLEM_TYPES,
      DOCUMENTO_NAO_ENCONTRADO: "https://example.test/missing",
      DOCUMENTO_JA_CONFIRMADO: "https://example.test/confirmed",
      DOCUMENTO_INVALIDO: "https://example.test/invalid",
      DOCUMENTO_DE_OUTRO_CLIENTE: "https://example.test/other-client",
    },
  };
});

it.each([
  "DOCUMENTO_NAO_ENCONTRADO",
  "DOCUMENTO_JA_CONFIRMADO",
  "DOCUMENTO_INVALIDO",
  "DOCUMENTO_DE_OUTRO_CLIENTE",
] as const)("uses the published URI source for %s", (code) => {
  expect(documentDraftProblem(code).type).toBe(OPEN_DRAFT_PROBLEM_TYPES[code]);
});
