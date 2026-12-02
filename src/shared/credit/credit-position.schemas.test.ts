import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
} from "@asteasolutions/zod-to-openapi";
import { describe, expect, it } from "vitest";

import { creditPositionSchema } from "./credit-position.schemas.js";

function creditPositionComponent() {
  const registry = new OpenAPIRegistry();
  registry.register("CreditPosition", creditPositionSchema);
  const { components } = new OpenApiGeneratorV31(
    registry.definitions,
  ).generateComponents();
  return components?.schemas?.CreditPosition as {
    properties: Record<string, { type?: string; description?: string }>;
    required: string[];
  };
}

describe("CreditPosition contract (BACK-07)", () => {
  it("publishes the unbilled orders amount as a required integer", () => {
    const component = creditPositionComponent();

    expect(component.properties.pedidosNaoFaturadosCentavos?.type).toBe(
      "integer",
    );
    expect(component.required).toContain("pedidosNaoFaturadosCentavos");
  });

  it("describes the available credit with the unbilled orders", () => {
    expect(
      creditPositionComponent().properties.limiteDisponivelCentavos
        ?.description,
    ).toContain("pedidosNaoFaturadosCentavos");
  });

  it("tells the web client that the unbilled orders are not deducted yet in this version", () => {
    const { properties } = creditPositionComponent();

    expect(properties.pedidosNaoFaturadosCentavos?.description).toContain(
      "Not deducted yet",
    );
    expect(properties.limiteDisponivelCentavos?.description).toContain(
      "Not deducted yet",
    );
  });

  it("accepts negative open and overdue amounts from unpaid credit notes", () => {
    expect(
      creditPositionSchema.safeParse({
        limiteCreditoCentavos: 1_000_000,
        emAbertoCentavos: -5_000,
        vencidoCentavos: -1_000,
        pedidosNaoFaturadosCentavos: 0,
        limiteDisponivelCentavos: 1_006_000,
      }).success,
    ).toBe(true);
  });

  it("rejects a credit position without the unbilled orders amount", () => {
    expect(
      creditPositionSchema.safeParse({
        limiteCreditoCentavos: 1_000_000,
        emAbertoCentavos: 0,
        vencidoCentavos: 0,
        limiteDisponivelCentavos: 1_000_000,
      }).success,
    ).toBe(false);
  });
});
