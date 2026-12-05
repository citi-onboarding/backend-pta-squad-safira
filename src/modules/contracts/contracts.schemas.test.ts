import { describe, expect, it } from "vitest";

import { createContractBodySchema } from "./contracts.schemas.js";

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
  { field: "prazoPagamentoDias", maximum: 2_147_483_647 },
  { field: "volumeMinimoCentavos", maximum: 2_147_483_647 },
];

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
