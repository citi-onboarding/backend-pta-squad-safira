import assert from "node:assert/strict";
import { describe, expect, it } from "vitest";
import { ZodType } from "zod";

import { contractListItemSchema } from "../../shared/contracts/contract-list-item.schemas.js";
import * as schemas from "./contracts.schemas.js";

const { contractDetailSchema, createContractBodySchema } = schemas;
const contractExports: Record<string, unknown> = schemas;

function createProblemSchema(): ZodType {
  const schema = contractExports.contractCreateProblemSchema;
  assert(
    schema instanceof ZodType,
    "Missing runtime schema: contractCreateProblemSchema",
  );
  return schema;
}

const validBody = {
  numero: "CT-EX-01",
  clienteId: "20000000-0000-4000-8000-000000000001",
  inicio: "2026-01-15",
  fim: "2027-01-14",
  avisoPrevioDias: 30,
  renovacaoAutomatica: false,
  temAditivo: false,
  arquivo: "CT-EX-01.pdf",
};

const numericLimits = [
  { field: "avisoPrevioDias", maximum: 3650 },
  { field: "antecedenciaAvisoDias", maximum: 3650 },
  { field: "prazoPagamentoDias", maximum: 2_147_483_647 },
  { field: "volumeMinimoCentavos", maximum: 2_147_483_647 },
];

const listItemFields = {
  id: "10000000-0000-4000-8000-000000000001",
  numero: validBody.numero,
  cliente: {
    id: validBody.clienteId,
    codigoErp: "C9001",
    razaoSocial: "Example Supply Client",
  },
  inicio: validBody.inicio,
  fim: validBody.fim,
  avisoPrevioDias: validBody.avisoPrevioDias,
  antecedenciaAvisoDias: 30,
  renovacaoAutomatica: validBody.renovacaoAutomatica,
  dataLimiteAviso: "2026-12-15",
  situacao: "AVISAR",
  diasAteDataLimite: 10,
  avisoTratadoEm: null,
  avisoTratadoPorNome: null,
};

const problemTypes = {
  CONTRATO_JA_CADASTRADO:
    "https://distrilux.dev/problems/contract-already-registered",
  CLIENTE_NAO_ENCONTRADO: "https://distrilux.dev/problems/client-not-found",
  DOCUMENTO_NAO_ENCONTRADO: "https://distrilux.dev/problems/document-not-found",
  DOCUMENTO_JA_CONFIRMADO:
    "https://distrilux.dev/problems/document-already-confirmed",
  DOCUMENTO_INVALIDO: "https://distrilux.dev/problems/invalid-document",
};

const conflictProblemFields = {
  type: problemTypes.CONTRATO_JA_CADASTRADO,
  title: "Conflict",
  status: 409,
  detail: "A contract with this number already exists.",
  instance: "/contratos",
  requestId: "contract-test-request",
};

const conflictProblem = {
  ...conflictProblemFields,
  codigo: "CONTRATO_JA_CADASTRADO",
};

describe("create contract body", () => {
  it("accepts a valid contract with a PDF filename", () => {
    expect(createContractBodySchema.safeParse(validBody).success).toBe(true);
  });

  it.each(numericLimits)(
    "accepts $field at its upper limit ($maximum)",
    ({ field, maximum }) => {
      const result = createContractBodySchema.safeParse({
        ...validBody,
        [field]: maximum,
      });
      expect(result.success).toBe(true);
    },
  );

  it.each(numericLimits)(
    "rejects $field above its upper limit ($maximum)",
    ({ field, maximum }) => {
      const result = createContractBodySchema.safeParse({
        ...validBody,
        [field]: maximum + 1,
      });
      expect(result.success).toBe(false);
    },
  );

  // Question 19: 30 days by default; the sales team may only lengthen it.
  it("defaults the notice lead time to 30 days", () => {
    expect(createContractBodySchema.parse(validBody)).toHaveProperty(
      "antecedenciaAvisoDias",
      30,
    );
  });

  it.each([30, 90])("accepts a notice lead time of %i days", (days) => {
    expect(
      createContractBodySchema.parse({
        ...validBody,
        antecedenciaAvisoDias: days,
      }),
    ).toHaveProperty("antecedenciaAvisoDias", days);
  });

  it("rejects a notice lead time shorter than 30 days", () => {
    const result = createContractBodySchema.safeParse({
      ...validBody,
      antecedenciaAvisoDias: 29,
    });
    expect(result.error?.issues.map(({ path }) => path)).toContainEqual([
      "antecedenciaAvisoDias",
    ]);
  });

  it("accepts a calculated notice deadline on 0001-01-01", () => {
    const result = createContractBodySchema.safeParse({
      ...validBody,
      inicio: "0001-01-01",
      fim: "0001-01-02",
      avisoPrevioDias: 1,
    });
    expect(result.success).toBe(true);
  });

  it("rejects a calculated notice deadline before 0001-01-01", () => {
    const result = createContractBodySchema.safeParse({
      ...validBody,
      inicio: "0001-01-01",
      fim: "0001-01-01",
      avisoPrevioDias: 1,
    });
    expect(result.success).toBe(false);
  });

  it("reports fim when the end date precedes the start date", () => {
    const result = createContractBodySchema.safeParse({
      ...validBody,
      fim: "2026-01-14",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ path }) => path)).toContainEqual([
      "fim",
    ]);
  });

  it.each(["folder/CT-EX-01.pdf", "folder\\CT-EX-01.pdf"])(
    "rejects a file path in arquivo (%s)",
    (arquivo) => {
      const result = createContractBodySchema.safeParse({
        ...validBody,
        arquivo,
      });
      expect(result.success).toBe(false);
    },
  );
});

describe("contract response schemas", () => {
  it("accepts and preserves boolean temAditivo in a list item", () => {
    for (const temAditivo of [true, false]) {
      const result = contractListItemSchema.safeParse({
        ...listItemFields,
        temAditivo,
      });
      expect(
        result.success,
        result.error?.issues.map(({ message }) => message).join(", "),
      ).toBe(true);
      expect(result.data).toHaveProperty("temAditivo", temAditivo);
    }
  });

  it("rejects a list item without temAditivo", () => {
    expect(
      contractListItemSchema.safeParse(listItemFields).success,
      "List items must require temAditivo",
    ).toBe(false);
  });

  it("rejects a list item with non-boolean temAditivo", () => {
    expect(
      contractListItemSchema.safeParse({
        ...listItemFields,
        temAditivo: "true",
      }).success,
    ).toBe(false);
  });

  it("accepts temAditivo with the shared list fields in the detail", () => {
    const result = contractDetailSchema.safeParse({
      ...listItemFields,
      temAditivo: true,
      prazoPagamentoDias: null,
      volumeMinimoCentavos: null,
      arquivo: validBody.arquivo,
      documentoId: null,
      criadoEm: "2026-12-05T12:00:00.000Z",
    });
    expect(result).toMatchObject({ success: true, data: { temAditivo: true } });
  });
});

// E03: who handled the notice and when.
describe("handled contract notice in the responses", () => {
  const listItem = { ...listItemFields, temAditivo: false };

  it("accepts an unhandled notice with both fields null", () => {
    expect(contractListItemSchema.safeParse(listItem).success).toBe(true);
  });

  it("accepts a handled notice with its time and the manager's name", () => {
    const result = contractListItemSchema.safeParse({
      ...listItem,
      avisoTratadoEm: "2026-12-10T13:00:00.000Z",
      avisoTratadoPorNome: "Fernanda Cavalcanti",
    });
    expect(result).toMatchObject({
      success: true,
      data: {
        avisoTratadoEm: "2026-12-10T13:00:00.000Z",
        avisoTratadoPorNome: "Fernanda Cavalcanti",
      },
    });
  });

  it("rejects a handled time that is not a full date-time", () => {
    expect(
      contractListItemSchema.safeParse({
        ...listItem,
        avisoTratadoEm: "2026-12-10",
        avisoTratadoPorNome: "Fernanda Cavalcanti",
      }).success,
    ).toBe(false);
  });

  it("requires avisoTratadoPorNome", () => {
    const withoutName: Record<string, unknown> = { ...listItem };
    delete withoutName.avisoTratadoPorNome;
    expect(contractListItemSchema.safeParse(withoutName).success).toBe(false);
  });

  it("carries both fields into the detail", () => {
    const result = contractDetailSchema.safeParse({
      ...listItem,
      avisoTratadoEm: "2026-12-10T13:00:00.000Z",
      avisoTratadoPorNome: "Fernanda Cavalcanti",
      prazoPagamentoDias: null,
      volumeMinimoCentavos: null,
      arquivo: validBody.arquivo,
      documentoId: null,
      criadoEm: "2026-12-05T12:00:00.000Z",
    });
    expect(result.success).toBe(true);
  });
});

describe("contract notice problems", () => {
  const noticeProblemTypes = {
    AVISO_JA_TRATADO: "https://distrilux.dev/problems/notice-already-handled",
    CONTRATO_SEM_AVISO:
      "https://distrilux.dev/problems/contract-without-notice",
  };

  function noticeProblemSchema(): ZodType {
    const schema = contractExports.contractNoticeProblemSchema;
    assert(
      schema instanceof ZodType,
      "Missing runtime schema: contractNoticeProblemSchema",
    );
    return schema;
  }

  const noticeProblem = {
    type: noticeProblemTypes.AVISO_JA_TRATADO,
    title: "Conflict",
    status: 409,
    detail: "The notice of this contract is already handled.",
    instance: "/contratos/10000000-0000-4000-8000-000000000001/aviso-tratado",
    requestId: "contract-test-request",
    codigo: "AVISO_JA_TRATADO",
  };

  it("exports exactly the notice problem codes and their type URIs", () => {
    expect(schemas).toHaveProperty("CONTRACT_NOTICE_PROBLEM_CODES", [
      "AVISO_JA_TRATADO",
      "CONTRATO_SEM_AVISO",
    ]);
    expect(schemas).toHaveProperty(
      "CONTRACT_NOTICE_PROBLEM_TYPES",
      noticeProblemTypes,
    );
  });

  it.each(["AVISO_JA_TRATADO", "CONTRATO_SEM_AVISO"] as const)(
    "accepts a 409 problem with %s",
    (codigo) => {
      expect(
        noticeProblemSchema().safeParse({
          ...noticeProblem,
          type: noticeProblemTypes[codigo],
          codigo,
        }).success,
      ).toBe(true);
    },
  );

  it("rejects a creation code, another status, or a missing code", () => {
    const schema = noticeProblemSchema();
    expect(
      schema.safeParse({ ...noticeProblem, codigo: "CONTRATO_JA_CADASTRADO" })
        .success,
      "creation code",
    ).toBe(false);
    expect(
      schema.safeParse({ ...noticeProblem, status: 422 }).success,
      "status 422",
    ).toBe(false);
    const withoutCode: Record<string, unknown> = { ...noticeProblem };
    delete withoutCode.codigo;
    expect(schema.safeParse(withoutCode).success, "missing codigo").toBe(false);
  });
});

describe("contract creation problems", () => {
  it("exports exactly the contract creation problem codes", () => {
    expect(schemas).toHaveProperty("CONTRACT_PROBLEM_CODES", [
      "CONTRATO_JA_CADASTRADO",
      "CLIENTE_NAO_ENCONTRADO",
      "DOCUMENTO_NAO_ENCONTRADO",
      "DOCUMENTO_JA_CONFIRMADO",
      "DOCUMENTO_INVALIDO",
    ]);
  });

  // IA-04: saving with documentoId confirms the document.
  it.each([
    [409, "DOCUMENTO_JA_CONFIRMADO"],
    [422, "DOCUMENTO_INVALIDO"],
  ] as const)("accepts a %d problem with %s", (status, codigo) => {
    expect(
      createProblemSchema().safeParse({
        ...conflictProblemFields,
        type: problemTypes[codigo],
        status,
        codigo,
      }).success,
    ).toBe(true);
  });

  it("exports the problem type URI for each contract creation code", () => {
    expect(schemas).toHaveProperty("CONTRACT_PROBLEM_TYPES", problemTypes);
  });

  it("accepts complete 409 and 422 problems with their codes", () => {
    const schema = createProblemSchema();
    expect(schema.safeParse(conflictProblem).success).toBe(true);
    expect(
      schema.safeParse({
        ...conflictProblemFields,
        type: problemTypes.CLIENTE_NAO_ENCONTRADO,
        title: "Unprocessable Content",
        status: 422,
        detail: "The client does not exist.",
        codigo: "CLIENTE_NAO_ENCONTRADO",
      }).success,
    ).toBe(true);
  });

  it("rejects invalid contract creation problems", () => {
    const schema = createProblemSchema();
    expect(
      schema.safeParse(conflictProblemFields).success,
      "missing codigo",
    ).toBe(false);
    expect(
      schema.safeParse({ ...conflictProblem, codigo: "UNKNOWN" }).success,
      "unknown codigo",
    ).toBe(false);
    expect(
      schema.safeParse({ ...conflictProblem, status: 400 }).success,
      "status 400",
    ).toBe(false);
    expect(
      schema.safeParse({ ...conflictProblem, extra: true }).success,
      "extra field",
    ).toBe(false);
  });
});
