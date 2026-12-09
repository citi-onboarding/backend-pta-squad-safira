import { expect, it } from "vitest";

import { rollLengths } from "./roll-lengths.js";

it("configures flexible cable, corrugated conduit and LED strip lengths by ERP product code", () => {
  expect(Object.keys(rollLengths)).not.toHaveLength(0);
  for (const code of Object.keys(rollLengths)) {
    expect(code).toMatch(/^P\d{5}$/);
  }
  expect(new Set(Object.values(rollLengths))).toEqual(new Set([100, 50, 5]));
});
