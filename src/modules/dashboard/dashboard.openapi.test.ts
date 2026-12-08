import { describe, expect, it } from "vitest";

import { createOpenApiDocument } from "../../shared/http/openapi.js";
import "./dashboard.openapi.js";

const dashboardAccess = ["200", "400", "401", "403"];

describe("dashboard OpenAPI contract", () => {
  const document = createOpenApiDocument();

  it("publishes the weekly summary with its optional date", () => {
    const week = document.paths?.["/painel/semana"]?.get;

    expect(week).toBeDefined();
    expect(
      week?.parameters?.map(
        (parameter) => "name" in parameter && parameter.name,
      ),
    ).toEqual(["data"]);
    expect(Object.keys(week?.responses ?? {}).sort()).toEqual(dashboardAccess);
  });

  it("publishes the overdue clients with an optional salesperson filter", () => {
    const overdue = document.paths?.["/painel/clientes-em-atraso"]?.get;

    expect(overdue).toBeDefined();
    expect(
      overdue?.parameters?.map(
        (parameter) => "name" in parameter && parameter.name,
      ),
    ).toEqual(["vendedor"]);
    expect(Object.keys(overdue?.responses ?? {}).sort()).toEqual(
      dashboardAccess,
    );
  });

  it("names the response schemas for the manager's app", () => {
    expect(Object.keys(document.components?.schemas ?? {})).toEqual(
      expect.arrayContaining([
        "WeeklySummary",
        "SalespersonSales",
        "StateSales",
        "OverdueClientList",
        "OverdueClient",
      ]),
    );
  });

  it("names the salesperson code of each overdue client, as the filter takes it", () => {
    const overdueClient = document.components?.schemas?.OverdueClient as {
      properties?: Record<string, { description?: string }>;
      required?: string[];
    };

    expect(overdueClient.required).toEqual(
      expect.arrayContaining(["codigoVendedor", "vendedorNome"]),
    );
    expect(overdueClient.properties?.codigoVendedor?.description).toContain(
      "vendedor",
    );
  });

  it("reports sales, not revenue, in the weekly summary (question 16)", () => {
    const schemas = document.components?.schemas ?? {};
    const propertiesOf = (name: string) =>
      Object.keys(
        (schemas[name] as { properties?: Record<string, unknown> } | undefined)
          ?.properties ?? {},
      );

    expect(propertiesOf("WeeklySummary")).toContain("vendasCentavos");
    expect(propertiesOf("SalespersonSales")).toContain("vendasCentavos");
    expect(propertiesOf("StateSales")).toContain("vendasCentavos");
    expect(JSON.stringify(schemas)).not.toContain("faturamentoCentavos");
    expect(schemas).not.toHaveProperty("SalespersonRevenue");
    expect(schemas).not.toHaveProperty("StateRevenue");
  });

  it("counts the churn risk by the latest calculation and active clients, like the risk list", () => {
    const summary = document.components?.schemas?.WeeklySummary as {
      properties?: Record<string, { description?: string }>;
    };
    const description = summary.properties?.clientesEmRisco?.description;

    expect(description).toContain("latest calculation");
    expect(description).toContain("ATIVO");
    expect(description).toContain("GET /clientes-em-risco");
    expect(description).not.toContain("each client's latest calculation");
  });
});
