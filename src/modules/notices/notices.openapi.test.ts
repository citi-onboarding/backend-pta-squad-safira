import { describe, expect, it } from "vitest";

import { createOpenApiDocument } from "../../shared/http/openapi.js";
import { noticesSchema } from "./notices.schemas.js";
import "./notices.openapi.js";

describe("notices OpenAPI contract", () => {
  const document = createOpenApiDocument();
  const notices = document.paths?.["/avisos"]?.get;

  it("publishes GET /avisos without parameters and with its access errors", () => {
    expect(notices).toBeDefined();
    expect(notices?.parameters ?? []).toEqual([]);
    expect(Object.keys(notices?.responses ?? {}).sort()).toEqual([
      "200",
      "400",
      "401",
      "403",
    ]);
  });

  it.each(["400", "401", "403"])(
    "publishes the %s response as Problem Details",
    (status) => {
      const response = notices?.responses?.[status] as {
        content?: Record<string, unknown>;
      };
      expect(Object.keys(response.content ?? {})).toEqual([
        "application/problem+json",
      ]);
    },
  );

  it("reuses the contract list item and publishes a valid example", () => {
    const success = notices?.responses?.["200"] as {
      content?: Record<string, { schema?: { $ref?: string } }>;
    };
    expect(success.content?.["application/json"]?.schema?.$ref).toBe(
      "#/components/schemas/Notices",
    );
    const schema = document.components?.schemas?.Notices as {
      example?: unknown;
      properties?: Record<string, { items?: { $ref?: string } }>;
    };
    expect(schema.properties?.contratos?.items?.$ref).toBe(
      "#/components/schemas/ContractListItem",
    );
    expect(schema.properties?.pedidos?.items?.$ref).toBe(
      "#/components/schemas/OrderWaitingForFinance",
    );
    expect(noticesSchema.safeParse(schema.example).success).toBe(true);
  });
});
