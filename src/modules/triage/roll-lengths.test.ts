import { expect, it } from "vitest";

import { rollLengths } from "./roll-lengths.js";

it("configures exactly the eight approved ERP roll lengths by product code", () => {
  expect(rollLengths).toEqual({
    P00001: 100,
    P00002: 100,
    P00003: 100,
    P00004: 100,
    P00005: 100,
    P00039: 50,
    P00040: 50,
    P00030: 5,
  });
});
