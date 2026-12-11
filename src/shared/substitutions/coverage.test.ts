import { describe, expect, it } from "vitest";

import { noCoverageReason } from "./coverage.js";
import type { CoveragePerson } from "./coverage.js";

const active: CoveragePerson = {
  papel: "VENDEDOR",
  ativo: true,
  codigoVendedor: "Patrícia Lins",
};
const inactive = { ...active, ativo: false };
const withoutCode = { ...active, codigoVendedor: null };
const manager = { ...active, papel: "GERENTE" as const };

describe("coverage of a substitution", () => {
  it.each([
    ["VENDEDOR_INATIVO", inactive, active],
    ["VENDEDOR_SEM_CODIGO", withoutCode, active],
    ["VENDEDOR_NAO_E_VENDEDOR", manager, active],
    ["SUBSTITUTO_INATIVO", active, inactive],
    ["SUBSTITUTO_NAO_E_VENDEDOR", active, manager],
  ])("answers %s", (reason, vendedor, substituto) => {
    expect(noCoverageReason(vendedor, substituto)).toBe(reason);
  });

  it.each([
    [
      "VENDEDOR_INATIVO",
      { ...manager, ativo: false, codigoVendedor: null },
      inactive,
    ],
    // Leaving the role is what the manager needs to read, not the lost code.
    ["VENDEDOR_NAO_E_VENDEDOR", { ...manager, codigoVendedor: null }, inactive],
    ["VENDEDOR_SEM_CODIGO", withoutCode, inactive],
    ["SUBSTITUTO_INATIVO", active, { ...manager, ativo: false }],
  ])("answers %s first", (reason, vendedor, substituto) => {
    expect(noCoverageReason(vendedor, substituto)).toBe(reason);
  });

  it.each([
    ["both are active salespeople", active],
    ["the substitute has no code", withoutCode],
  ])("covers when %s", (_case, substituto) => {
    expect(noCoverageReason(active, substituto)).toBeNull();
  });
});
