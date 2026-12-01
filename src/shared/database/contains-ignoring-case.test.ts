import { describe, expect, it } from "vitest";

import {
  containsIgnoringCase,
  escapeLikePattern,
} from "./contains-ignoring-case.js";

describe("search term filters", () => {
  it("escapes the LIKE wildcards and the backslash", () => {
    expect(escapeLikePattern("10%_a\\b")).toBe("10\\%\\_a\\\\b");
  });

  it("keeps ordinary text as it is", () => {
    expect(escapeLikePattern("Cabo flexível 2,5 mm²")).toBe(
      "Cabo flexível 2,5 mm²",
    );
  });

  it("builds a case-insensitive contains filter", () => {
    expect(containsIgnoringCase("p_9")).toEqual({
      contains: "p\\_9",
      mode: "insensitive",
    });
  });
});
