import { describe, expect, it } from "vitest";

import { createOpenApiDocument } from "../../shared/http/openapi.js";
import "./products.openapi.js";

describe("products OpenAPI contract", () => {
  const document = createOpenApiDocument();

  it("publishes the product search with its query and page response", () => {
    const search = document.paths?.["/produtos"]?.get;

    expect(search).toBeDefined();
    expect(
      search?.parameters?.map(
        (parameter) => "name" in parameter && parameter.name,
      ),
    ).toEqual(["busca", "pagina"]);
    expect(Object.keys(search?.responses ?? {}).sort()).toEqual([
      "200",
      "400",
      "401",
      "403",
    ]);
  });

  it("names the product page schemas for the web client", () => {
    expect(Object.keys(document.components?.schemas ?? {})).toEqual(
      expect.arrayContaining(["ProductPage", "ProductListItem"]),
    );
  });
});
