import { describe, expect, it } from "vitest";

import { VERSAO_MODELO_SEED } from "./model-version.js";

describe("VERSAO_MODELO_SEED", () => {
  // The seed rows already in the databases carry this value; changing it
  // would make the list and S3T06 count old seed rows as real ones.
  it("is the value the seed rows already carry", () => {
    expect(VERSAO_MODELO_SEED).toBe("seed");
  });
});
