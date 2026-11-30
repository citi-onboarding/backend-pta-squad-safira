import { describe, expect, it } from "vitest";

import { createOpenApiDocument } from "../../shared/http/openapi.js";
import "./orders.openapi.js";

function responseCodes(operation: { responses?: object } | undefined) {
  return Object.keys(operation?.responses ?? {}).sort();
}

describe("orders OpenAPI contract", () => {
  const document = createOpenApiDocument();

  it("publishes opening a draft with 201 for a new one and 200 for an existing one", () => {
    expect(responseCodes(document.paths?.["/pedidos"]?.post)).toEqual([
      "200",
      "201",
      "400",
      "401",
      "403",
      "404",
      "422",
    ]);
  });

  it("publishes reading an order", () => {
    expect(responseCodes(document.paths?.["/pedidos/{id}"]?.get)).toEqual([
      "200",
      "400",
      "401",
      "403",
      "404",
    ]);
  });

  it("publishes replacing the items with 409 for a closed status and 422 for the rules", () => {
    expect(responseCodes(document.paths?.["/pedidos/{id}/itens"]?.put)).toEqual(
      ["200", "400", "401", "403", "404", "409", "422"],
    );
  });

  it("uses the shared CreditPosition component in the order", () => {
    const schemas = document.components?.schemas ?? {};
    const creditRefs = JSON.stringify(schemas).match(
      /#\/components\/schemas\/CreditPosition"/g,
    );

    expect(Object.keys(schemas)).toEqual(
      expect.arrayContaining(["Order", "OrderItem", "CreditPosition"]),
    );
    expect(
      Object.keys(schemas).filter((name) => name.startsWith("Credit")),
    ).toEqual(["CreditPosition"]);
    expect(creditRefs).toHaveLength(1);
  });
});
