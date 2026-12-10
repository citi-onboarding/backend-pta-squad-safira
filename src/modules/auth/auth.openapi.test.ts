import { describe, expect, it } from "vitest";

import { createOpenApiDocument } from "../../shared/http/openapi.js";
import "./auth.openapi.js";
import { currentUserProfileSchema } from "./auth.schemas.js";

interface SchemaObject {
  properties?: Record<string, unknown>;
  required?: string[];
}

const patricia = {
  id: "019a0000-0000-7000-8000-000000000011",
  nome: "Patrícia",
  papel: "VENDEDOR",
};

describe("auth OpenAPI contract", () => {
  const document = createOpenApiDocument();
  const schemas = document.components?.schemas ?? {};
  const schema = (name: string) => schemas[name] as SchemaObject;
  const responseSchema = (path: string, method: "get" | "post") => {
    const operation = document.paths?.[path]?.[method];
    return JSON.stringify(operation?.responses["200"]);
  };

  it("publishes the substitutions in force in the current user", () => {
    expect(responseSchema("/auth/me", "get")).toContain(
      "#/components/schemas/CurrentUserProfile",
    );
    expect(schema("CurrentUserProfile").required?.sort()).toEqual([
      "id",
      "nome",
      "papel",
      "substituicoesEmVigor",
    ]);
    expect(schema("ActiveSubstitution").required?.sort()).toEqual([
      "codigoVendedor",
      "fim",
      "id",
      "vendedorNome",
    ]);
  });

  it("keeps the sign-in answer without them", () => {
    expect(responseSchema("/auth/login", "post")).toContain(
      "#/components/schemas/CurrentUser",
    );
    expect(responseSchema("/auth/login", "post")).not.toContain(
      "CurrentUserProfile",
    );
    expect(schema("CurrentUser").required?.sort()).toEqual([
      "id",
      "nome",
      "papel",
    ]);
  });

  it("accepts the current user of a substitute and of who covers nobody", () => {
    const substitution = {
      id: "019a0000-0000-7000-8000-000000000201",
      vendedorNome: "Patrícia",
      codigoVendedor: "Patrícia Lins",
      fim: "2027-01-15",
    };

    for (const substituicoesEmVigor of [[], [substitution]]) {
      const profile = { ...patricia, substituicoesEmVigor };
      expect(currentUserProfileSchema.parse(profile)).toEqual(profile);
    }
    expect(currentUserProfileSchema.safeParse(patricia).success).toBe(false);
  });
});
