import { describe, expect, it } from "vitest";

import { createOpenApiDocument } from "../../shared/http/openapi.js";
import "./risk.openapi.js";
import {
  churnRiskContactProblemSchema,
  churnRiskListQuerySchema,
  churnRiskListSchema,
  riskIdSchema,
} from "./risk.schemas.js";

interface SchemaObject {
  properties?: Record<string, { enum?: string[]; description?: string }>;
  required?: string[];
  enum?: string[];
}

const listItem = {
  riscoId: "019a0000-0000-7000-8000-000000000101",
  cliente: {
    id: "019a0000-0000-7000-8000-000000000001",
    codigoErp: "C9001",
    razaoSocial: "Construtora Exemplo Ltda",
    segmento: "Construtora",
  },
  codigoVendedor: "Patrícia Lins",
  vendedorNome: "Patrícia",
  faixa: "ALTO",
  motivoPrincipal: "Está há 75 dias sem comprar.",
  calculadoEm: "2026-12-07T09:00:00.000Z",
  ultimaCompraEm: "2026-09-23",
  faturamento12MesesCentavos: 4_830_000,
  contato: null,
  prazoContato: "2026-12-14",
  contatoAtrasado: false,
};

describe("churn-risk OpenAPI contract", () => {
  const document = createOpenApiDocument();
  const schemas = document.components?.schemas ?? {};
  const schema = (name: string) => schemas[name] as SchemaObject;

  it("publishes the list with the salesperson and segment filters", () => {
    const list = document.paths?.["/clientes-em-risco"]?.get;

    expect(list).toBeDefined();
    expect(
      list?.parameters?.map(
        (parameter) => "name" in parameter && parameter.name,
      ),
    ).toEqual(["vendedor", "segmento"]);
    expect(Object.keys(list?.responses ?? {}).sort()).toEqual([
      "200",
      "400",
      "401",
      "403",
    ]);
  });

  it("publishes the contact record with its body and the two conflicts", () => {
    const contact =
      document.paths?.["/clientes-em-risco/{riscoId}/contato"]?.post;

    expect(contact).toBeDefined();
    expect(contact?.requestBody).toMatchObject({ required: true });
    expect(schema("RecordChurnRiskContact").required).toEqual([
      "resultado",
      "proximaAcao",
    ]);
    expect(schema("ChurnContactOutcome").enum).toEqual([
      "VAI_VOLTAR_A_COMPRAR",
      "SEM_INTERESSE",
      "PROBLEMA_COM_A_DISTRILUX",
      "SEM_RESPOSTA",
      "CLIENTE_PERDIDO",
    ]);
    expect(Object.keys(contact?.responses ?? {}).sort()).toEqual([
      "200",
      "400",
      "401",
      "403",
      "404",
      "409",
    ]);
    expect(schema("ChurnRiskContactProblem").properties?.codigo?.enum).toEqual([
      "CONTATO_JA_REGISTRADO",
      "RISCO_DESATUALIZADO",
    ]);
  });

  it("answers RISCO_DESATUALIZADO for every risk that is not an item of the current list", () => {
    const contact =
      document.paths?.["/clientes-em-risco/{riscoId}/contato"]?.post;
    const conflict = contact?.responses?.["409"] as
      { description?: string } | undefined;
    const codeDescription = schema("ChurnRiskContactProblem").properties?.codigo
      ?.description;

    for (const description of [conflict?.description, codeDescription]) {
      expect(description).toContain("not an item of the current list");
      expect(description).toContain("most recent calculation");
      expect(description).toContain("latest calculation");
      expect(description).toContain("BAIXO");
      expect(description).toContain("ATIVO");
    }
  });

  it("names the response schemas for the web client and the manager's app", () => {
    expect(Object.keys(schemas)).toEqual(
      expect.arrayContaining([
        "ChurnRiskList",
        "ChurnRiskListItem",
        "ChurnRiskContactProblem",
      ]),
    );
    expect(schema("ChurnRiskList").required?.sort()).toEqual([
      "calculadoEm",
      "itens",
      "segmentos",
      "vendedores",
    ]);
  });

  it("publishes every item field of the card, only the high and medium bands, and no probability", () => {
    const item = schema("ChurnRiskListItem");

    expect(Object.keys(item.properties ?? {}).sort()).toEqual([
      "calculadoEm",
      "cliente",
      "codigoVendedor",
      "contato",
      "contatoAtrasado",
      "faixa",
      "faturamento12MesesCentavos",
      "motivoPrincipal",
      "prazoContato",
      "riscoId",
      "ultimaCompraEm",
      "vendedorNome",
    ]);
    expect(item.properties?.faixa?.enum).toEqual(["ALTO", "MEDIO"]);
    expect(JSON.stringify(item.properties?.contato)).toContain('"type":"null"');
  });

  it("states that revenue and last purchase come from receivables, not sales (RN-17, RN-18)", () => {
    const item = schema("ChurnRiskListItem");

    expect(item.properties?.faturamento12MesesCentavos?.description).toContain(
      "receivables",
    );
    expect(item.properties?.ultimaCompraEm?.description).toContain(
      "receivables",
    );
    expect(JSON.stringify(item)).not.toContain("vendasCentavos");
  });

  // PM review of PR #53: the same rule as the profile's last order.
  it("dates the last purchase by the latest issue date, as the profile does", () => {
    const description =
      schema("ChurnRiskListItem").properties?.ultimaCompraEm?.description;

    expect(description).toContain(
      "Latest issue date of the client's receivables",
    );
    expect(description).not.toContain("pedidoErp");
  });

  it("parses an example list with a deadline, a late contact, and a recorded contact", () => {
    const list = {
      calculadoEm: "2026-12-07T09:00:00.000Z",
      segmentos: ["Construtora", "Revenda"],
      vendedores: [{ codigoVendedor: "Patrícia Lins", nome: "Patrícia" }],
      itens: [
        listItem,
        {
          ...listItem,
          riscoId: "019a0000-0000-7000-8000-000000000102",
          contatoAtrasado: true,
        },
        {
          ...listItem,
          riscoId: "019a0000-0000-7000-8000-000000000103",
          faixa: "MEDIO",
          prazoContato: null,
          contato: {
            em: "2026-12-08T13:30:00.000Z",
            porNome: "Fernanda Cavalcanti",
            resultado: "SEM_RESPOSTA",
            proximaAcao: "Tentar de novo amanhã cedo.",
          },
        },
      ],
    };

    expect(churnRiskListSchema.parse(list)).toEqual(list);
  });

  it("parses the list before any calculation", () => {
    const empty = {
      calculadoEm: null,
      segmentos: [],
      vendedores: [],
      itens: [],
    };

    expect(churnRiskListSchema.parse(empty)).toEqual(empty);
  });

  it("rejects the low band in the list", () => {
    expect(() =>
      churnRiskListSchema.parse({
        calculadoEm: "2026-12-07T09:00:00.000Z",
        segmentos: [],
        vendedores: [],
        itens: [{ ...listItem, faixa: "BAIXO" }],
      }),
    ).toThrow();
  });

  it("trims the filters and rejects unknown query parameters", () => {
    expect(
      churnRiskListQuerySchema.parse({
        vendedor: "  Patrícia Lins ",
        segmento: " ",
      }),
    ).toEqual({ vendedor: "Patrícia Lins", segmento: "" });
    expect(() => churnRiskListQuerySchema.parse({ pagina: "2" })).toThrow();
    expect(() =>
      churnRiskListQuerySchema.parse({ segmento: "x".repeat(101) }),
    ).toThrow();
  });

  it("rejects a malformed risk id", () => {
    expect(() => riskIdSchema.parse({ riscoId: "C9001" })).toThrow();
  });

  it("parses both contact conflicts", () => {
    for (const codigo of ["CONTATO_JA_REGISTRADO", "RISCO_DESATUALIZADO"]) {
      const problem = {
        type: "https://distrilux.dev/problems/churn-risk-contact",
        title: "Conflict",
        status: 409,
        detail: "The contact was already recorded.",
        instance:
          "/clientes-em-risco/019a0000-0000-7000-8000-000000000101/contato",
        requestId: "example-request",
        codigo,
      };

      expect(churnRiskContactProblemSchema.parse(problem)).toEqual(problem);
    }
  });
});
