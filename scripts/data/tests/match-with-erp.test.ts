import { describe, expect, it } from "vitest";

import { cleanSpreadsheets } from "../clean-spreadsheets.js";
import { type MatchingReferences, matchWithErp } from "../match-with-erp.js";
import { SPREADSHEETS } from "../read-spreadsheets.js";
import {
  clientRow,
  orderRow,
  receivableRow,
  sheetsOf,
} from "./spreadsheet-fixtures.js";

const customer = {
  id: "customer-a",
  codigoErp: "C0001",
  cnpj: "11222333000181",
  razaoSocial: "Életrica Exemplo S.A.",
};

const otherCustomer = {
  id: "customer-b",
  codigoErp: "C0002",
  cnpj: "45723174000110",
  razaoSocial: "Outro Cliente S.A.",
};

const product = { id: "product-a", codigoErp: "P00010", unidade: "M" };

function match(
  parts: Parameters<typeof sheetsOf>[0],
  overrides: Partial<MatchingReferences> = {},
) {
  return matchWithErp(cleanSpreadsheets(sheetsOf(parts)), {
    clientes: [customer, otherCustomer],
    produtos: [product],
    titulos: [],
    pedidos: new Map(),
    ...overrides,
  });
}

describe("historical customer and product references", () => {
  it("uses normalized ERP codes, CNPJ, and an unambiguous source code alias", () => {
    const result = match({
      clientes: [clientRow({ "Cód.": "C999" })],
      pedidos: [
        orderRow({ Cliente: " c1 " }),
        orderRow({
          "Nº Pedido": 1002,
          Cliente: "c999",
          Produto: " p00010 ",
        }),
      ],
      titulos: [receivableRow({ id_cliente: "c999" })],
    });

    expect(result.pedidos.map(({ values }) => values.clienteId)).toEqual([
      customer.id,
      customer.id,
    ]);
    expect(result.pedidos[1]?.values.produtoId).toBe(product.id);
    expect(result.titulos[0]?.values.clienteId).toBe(customer.id);
    expect(result.descartes).toContainEqual(
      expect.objectContaining({ motivo: "cliente já existe no ERP" }),
    );
  });

  it("leaves a customer row pending when its code and CNPJ identify different customers", () => {
    const result = match({
      clientes: [clientRow({ CNPJ: "45.723.174/0001-10" })],
    });

    expect(result.descartes).toEqual([]);
    expect(result.pendencias).toHaveLength(1);
  });

  it.each([
    { order: "source order", reverseRows: false },
    { order: "reverse order", reverseRows: true },
  ])(
    "keeps a legacy customer code with conflicting CNPJs pending in $order",
    ({ reverseRows }) => {
      const code = "C9999";
      const clientes = [
        clientRow({ "Cód.": code, CNPJ: "11.222.333/0001-81" }),
        clientRow({ "Cód.": code, CNPJ: "45.723.174/0001-10" }),
      ];
      const result = match({
        clientes: reverseRows ? [...clientes].reverse() : clientes,
        pedidos: [orderRow({ Cliente: code })],
        titulos: [receivableRow({ id_cliente: code })],
      });

      expect({
        orders: result.pedidos.length,
        receivables: result.titulos.length,
        pendingFiles: result.pendencias
          .map((row) => row.arquivo)
          .filter((file) => file !== SPREADSHEETS.clientes.file)
          .sort(),
      }).toEqual({
        orders: 0,
        receivables: 0,
        pendingFiles: [
          SPREADSHEETS.pedidos.file,
          SPREADSHEETS.titulos.file,
        ].sort(),
      });
    },
  );

  it("uses a unique normalized ERP company name and retains the source spelling", () => {
    const originalName = "eletrica   EXEMPLO s.a.";
    const result = match({ pedidos: [orderRow({ Cliente: originalName })] });

    expect(result.pedidos[0]?.values).toMatchObject({
      clienteId: customer.id,
      produtoId: product.id,
      clienteNomeOriginal: originalName,
    });
  });

  it("leaves ambiguous names, unknown names, and unknown products pending", () => {
    const result = match(
      {
        pedidos: [
          orderRow({ Cliente: "eletrica exemplo s.a." }),
          orderRow({ "Nº Pedido": 1002, Cliente: "Unknown Customer" }),
          orderRow({ "Nº Pedido": 1003, Produto: "P99999" }),
        ],
      },
      {
        clientes: [
          customer,
          { ...otherCustomer, razaoSocial: customer.razaoSocial },
        ],
      },
    );

    expect(result.pedidos).toEqual([]);
    expect(result.pendencias.map((row) => row.linhaPlanilha)).toEqual([
      2, 3, 4,
    ]);
  });
});

describe("historical quantity checks", () => {
  it("accepts the ERP unit and rejects a different unit", () => {
    const result = match({
      pedidos: [
        orderRow({ Qtd: "10 m" }),
        orderRow({ "Nº Pedido": 1002, Qtd: "10 cx" }),
      ],
    });

    expect(result.pedidos.map(({ values }) => values.quantidade)).toEqual([10]);
    expect(result.pendencias).toHaveLength(1);
    expect(result.pendencias[0]?.linhaPlanilha).toBe(3);
  });

  it("rejects quantities twenty and one hundred times the median, keeping a smaller one", () => {
    const quantities = [10, 10, 10, 10, 10, 10, 10, 199, 200, 1000];
    const result = match({
      pedidos: quantities.map((quantity, index) =>
        orderRow({ "Nº Pedido": 1001 + index, Qtd: quantity }),
      ),
    });

    expect(result.pedidos.map(({ values }) => values.quantidade)).toEqual(
      quantities.slice(0, 8),
    );
    expect(
      result.pendencias.map(({ linhaPlanilha, motivos }) => ({
        linhaPlanilha,
        motivos,
      })),
    ).toEqual([
      { linhaPlanilha: 10, motivos: ["quantidade muito acima do usual"] },
      { linhaPlanilha: 11, motivos: ["quantidade muito acima do usual"] },
    ]);
  });

  it("keeps a large quantity when the product has fewer than ten rows", () => {
    const result = match({
      pedidos: [orderRow(), orderRow({ "Nº Pedido": 1002, Qtd: 1000 })],
    });

    expect(result.pedidos.map(({ values }) => values.quantidade)).toEqual([
      10, 1000,
    ]);
    expect(result.pendencias).toEqual([]);
  });
});

describe("ERP precedence over spreadsheet rows", () => {
  it("discards an existing ERP installment and resolves a missing customer by number", () => {
    const result = match(
      {
        titulos: [
          receivableRow(),
          receivableRow({ id_cliente: null, parcela: "2/2" }),
          receivableRow({ id_titulo: "100003", id_cliente: null }),
        ],
      },
      {
        titulos: [
          { numero: "100001", parcela: 1, clienteId: otherCustomer.id },
        ],
      },
    );

    expect(result.descartes).toContainEqual(
      expect.objectContaining({
        linhaPlanilha: 2,
        motivo: "título já existe no ERP",
      }),
    );
    expect(result.titulos).toMatchObject([
      { values: { parcela: 2, clienteId: otherCustomer.id } },
    ]);
    expect(result.pendencias).toContainEqual(
      expect.objectContaining({ linhaPlanilha: 4 }),
    );
  });

  it("uses the authoritative order item and leaves divergent items without an ERP match pending", () => {
    const result = match(
      {
        pedidos: [
          orderRow({ Status: "Cancelado" }),
          orderRow({ Qtd: 15, Status: "Cancelado" }),
          orderRow({ "Nº Pedido": 1002 }),
          orderRow({ "Nº Pedido": 1002, Qtd: 25 }),
        ],
        titulos: [receivableRow(), receivableRow({ valor: "100,00" })],
      },
      {
        pedidos: new Map([
          [
            "1001",
            {
              numero: 1001,
              cliente: "C0002",
              itens: [
                {
                  produto: "P00010",
                  quantidade: 20,
                  precoUnitarioCentavos: 300,
                },
              ],
            },
          ],
          ["1002", { numero: 1002, cliente: "C0001", itens: [] }],
        ]),
      },
    );

    expect(result.pedidos).toHaveLength(1);
    expect(result.pedidos[0]?.values).toMatchObject({
      clienteId: otherCustomer.id,
      quantidade: 20,
      precoUnitarioCentavos: 300,
      cancelado: true,
    });
    expect(result.titulos).toEqual([]);
    expect(result.pendencias).toHaveLength(2);
  });
});
