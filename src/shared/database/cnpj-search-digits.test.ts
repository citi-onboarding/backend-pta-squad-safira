import { describe, expect, it } from "vitest";

import { cnpjSearchDigits } from "./cnpj-search-digits.js";

describe("cnpjSearchDigits", () => {
  it.each([
    ["11.222.333/0001-81", "11222333000181"],
    ["11222333000181", "11222333000181"],
    ["112", "112"],
    [" 11 222 ", "11222"],
  ])("reads %s as the CNPJ digits %s", (term, digits) => {
    expect(cnpjSearchDigits(term)).toBe(digits);
  });

  it.each([
    ["a code with letters", "C0001"],
    ["a name", "Construtora"],
    ["fewer than 3 digits", "1.2"],
    ["only punctuation", "./-"],
  ])("does not read %s as a CNPJ search", (_case, term) => {
    expect(cnpjSearchDigits(term)).toBeUndefined();
  });
});
