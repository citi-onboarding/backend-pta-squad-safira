import { describe, expect, it } from "vitest";

import {
  type CleanResult,
  cleanSpreadsheets,
  installmentNumber,
  normalizeClientCode,
  normalizeCnpj,
  orderCancelled,
  parseDate,
  parseMoney,
  parseQuantity,
  receivableStatus,
  summarizeCleaning,
} from "../clean-spreadsheets.js";
import { SPREADSHEETS, type Spreadsheets } from "../read-spreadsheets.js";
import {
  cellOf,
  clientRow,
  orderRow,
  receivableRow,
  sheetsOf,
} from "./spreadsheet-fixtures.js";

const CLIENTS_FILE = SPREADSHEETS.clientes.file;
const ORDERS_FILE = SPREADSHEETS.pedidos.file;
const RECEIVABLES_FILE = SPREADSHEETS.titulos.file;

function summaryOf(sheets: Spreadsheets, result: CleanResult, file: string) {
  const summary = summarizeCleaning(sheets, result).find(
    (item) => item.arquivo === file,
  );
  if (summary === undefined) {
    throw new Error(`No summary for ${file}`);
  }
  return summary;
}

function reasonsAt(result: CleanResult, file: string, row: number) {
  return {
    descartes: result.descartes
      .filter((item) => item.arquivo === file && item.linhaPlanilha === row)
      .map((item) => item.motivo),
    pendencias: result.pendencias
      .filter((item) => item.arquivo === file && item.linhaPlanilha === row)
      .flatMap((item) => item.motivos),
    correcoes: result.correcoes
      .filter((item) => item.arquivo === file && item.linhaPlanilha === row)
      .map((item) => item.problema),
  };
}

describe("parseDate", () => {
  it("reads every recognized form as the same calendar day", () => {
    expect(parseDate(cellOf(new Date(Date.UTC(2026, 1, 3))))).toBe(
      "2026-02-03",
    );
    for (const written of [
      "03/02/2026",
      "03.02.2026",
      "03-02-2026",
      "2026-02-03",
      "03/02/26",
      " 03/02/2026 ",
    ]) {
      expect(parseDate(cellOf(written))).toBe("2026-02-03");
    }
  });

  it("reads a five-digit Excel serial number from 1899-12-30", () => {
    expect(parseDate(cellOf("46296"))).toBe("2026-10-01");
    expect(parseDate(cellOf("46295"))).toBe("2026-09-30");
  });

  it("returns null for an impossible day or an unknown form", () => {
    for (const written of ["31/02/2026", "março", "2026/02/03", "3/2"]) {
      expect(parseDate(cellOf(written))).toBeNull();
    }
    expect(parseDate(cellOf(null))).toBeNull();
  });
});

describe("parseMoney", () => {
  it("reads a dot followed by groups of three digits as thousands", () => {
    expect(parseMoney(cellOf("12.000"))).toBe(1_200_000);
    expect(parseMoney(cellOf("1.234.567"))).toBe(123_456_700);
  });

  it("reads a dot followed by one or two digits as the decimal point", () => {
    expect(parseMoney(cellOf("1234.56"))).toBe(123_456);
    expect(parseMoney(cellOf("12.5"))).toBe(1_250);
  });

  it("removes R$, keeps the minus sign, and reads the decimal comma", () => {
    expect(parseMoney(cellOf("R$ 1.234,56"))).toBe(123_456);
    expect(parseMoney(cellOf("-1.234,56"))).toBe(-123_456);
    expect(parseMoney(cellOf("85,00"))).toBe(8_500);
    expect(parseMoney(cellOf("1234"))).toBe(123_400);
  });

  it("keeps the minus sign written before or after R$", () => {
    expect(parseMoney(cellOf("R$ -100"))).toBe(-10_000);
    expect(parseMoney(cellOf("-R$ 100"))).toBe(-10_000);
    expect(parseMoney(cellOf("R$ -1.234,56"))).toBe(-123_456);
  });

  it("converts a number cell to integer cents without float noise", () => {
    expect(parseMoney(cellOf(12.5))).toBe(1_250);
    expect(parseMoney(cellOf(0.29))).toBe(29);
    expect(parseMoney(cellOf(1234.56))).toBe(123_456);
  });

  it("returns null for a value written with words or an unreadable value", () => {
    for (const written of ["1200 reais", "doze mil", "1,2,3", "R$"]) {
      expect(parseMoney(cellOf(written))).toBeNull();
    }
    expect(parseMoney(cellOf(null))).toBeNull();
  });
});

describe("statuses", () => {
  it("maps every spelling of a receivable status to the portal status", () => {
    expect(receivableStatus("Pago ")).toBe("PAGO");
    expect(receivableStatus("PAGO")).toBe("PAGO");
    expect(receivableStatus("em aberto")).toBe("EM_ABERTO");
    expect(receivableStatus("EM  ABERTO")).toBe("EM_ABERTO");
    expect(receivableStatus("Vencido ")).toBe("VENCIDO");
    expect(receivableStatus("Estornado")).toBe("ESTORNADO");
    expect(receivableStatus("Quitado")).toBeNull();
  });

  it("maps the order status to the cancelled flag", () => {
    expect(orderCancelled("faturado ")).toBe(false);
    expect(orderCancelled("FATURADO")).toBe(false);
    expect(orderCancelled("CANCELADO")).toBe(true);
    expect(orderCancelled("Devolvido")).toBeNull();
  });
});

describe("client codes, CNPJ, and installments", () => {
  it("writes client codes with a capital letter and four digits", () => {
    for (const written of ["c0012", "C012", " C0012", "C0012 "]) {
      expect(normalizeClientCode(written)).toBe("C0012");
    }
    expect(normalizeClientCode("Construtora Exemplo")).toBeNull();
  });

  it("accepts only C as the letter of a client code", () => {
    expect(normalizeClientCode("x12")).toBeNull();
    expect(normalizeClientCode("D0012")).toBeNull();
  });

  it("writes a CNPJ with 14 digits, adding the zeros a number loses", () => {
    expect(normalizeCnpj(cellOf("11.222.333/0001-81"))).toBe("11222333000181");
    expect(normalizeCnpj(cellOf("11222333000181"))).toBe("11222333000181");
    expect(normalizeCnpj(cellOf(1_222_333_000_181))).toBe("01222333000181");
    expect(normalizeCnpj(cellOf("123.456"))).toBeNull();
  });

  it("reads the installment number before / or de", () => {
    expect(installmentNumber("1/2")).toBe(1);
    expect(installmentNumber("10/12")).toBe(10);
    expect(installmentNumber("1 de 2")).toBe(1);
    expect(installmentNumber("primeira")).toBeNull();
  });
});

describe("parseQuantity", () => {
  it("keeps positive whole numbers and the unit written with them", () => {
    expect(parseQuantity(cellOf(10))).toEqual({
      quantidade: 10,
      unidadeEscrita: null,
    });
    expect(parseQuantity(cellOf("12,0"))).toEqual({
      quantidade: 12,
      unidadeEscrita: null,
    });
    expect(parseQuantity(cellOf("10 cx"))).toEqual({
      quantidade: 10,
      unidadeEscrita: "cx",
    });
  });

  it("returns null for zero, negative, or fractional quantities", () => {
    for (const written of [0, -3, 2.5, "2,5", "0 un", "dez"]) {
      expect(parseQuantity(cellOf(written))).toBeNull();
    }
  });
});

describe("cleanSpreadsheets: the count of each file", () => {
  it("puts every receivable in exactly one place and closes the count", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ id_titulo: "100001" }),
        receivableRow({ id_titulo: "100002" }),
        receivableRow({ id_titulo: "100003" }),
        receivableRow({
          id_titulo: "100004",
          valor: "-85,00",
          status: "Estornado",
        }),
        receivableRow({ id_titulo: "100005", status: "Quitado" }),
        receivableRow({ id_titulo: "100001" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);
    const summary = summaryOf(sheets, result, RECEIVABLES_FILE);

    expect(summary).toMatchObject({
      lidas: 6,
      emBranco: 0,
      limpas: 3,
      descartadas: 2,
      pendentes: 1,
    });
    expect(result.titulos).toHaveLength(3);
  });

  it("skips blank rows without counting them as read", () => {
    const sheets = sheetsOf({
      clientes: [
        clientRow(),
        null,
        clientRow({ "Cód.": "C0002", CNPJ: "45.723.174/0001-10" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(summaryOf(sheets, result, CLIENTS_FILE)).toMatchObject({
      lidas: 2,
      emBranco: 1,
      limpas: 2,
      descartadas: 0,
      pendentes: 0,
    });
  });

  it("closes the count of every file on a mixed sample", () => {
    const sheets = sheetsOf({
      clientes: [
        clientRow(),
        clientRow({ "Cód.": null, CNPJ: null }),
        clientRow({ "Cód.": "TOTAL", "Razão Social": null, CNPJ: null }),
      ],
      pedidos: [
        orderRow(),
        orderRow({ Produto: null }),
        orderRow(),
        orderRow({ Produto: "P00011", Qtd: "2,5" }),
      ],
      titulos: [
        receivableRow(),
        receivableRow({ id_titulo: "100002", data_emissao: "01/10/2026" }),
        receivableRow({ id_titulo: "100003", valor: "doze mil" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    for (const summary of summarizeCleaning(sheets, result)) {
      expect(summary.lidas).toBe(
        summary.limpas + summary.descartadas + summary.pendentes,
      );
      expect(summary.corrigidas).toBeLessThanOrEqual(summary.limpas);
    }
  });
});

describe("cleanSpreadsheets: discards with a reason", () => {
  it("discards a total line", () => {
    const sheets = sheetsOf({
      clientes: [
        clientRow(),
        clientRow({ "Cód.": "TOTAL", "Razão Social": null, CNPJ: null }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.clientes).toHaveLength(1);
    expect(reasonsAt(result, CLIENTS_FILE, 3).descartes).toEqual([
      "total line",
    ]);
  });

  it("discards a reversed receivable with a negative value", () => {
    const sheets = sheetsOf({
      titulos: [receivableRow({ valor: "-1.234,56", status: "Estornado" })],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos).toHaveLength(0);
    expect(reasonsAt(result, RECEIVABLES_FILE, 2).descartes).toEqual([
      "reversed receivable",
    ]);
  });

  it("discards receivables issued from 2026-10-01, in any date form", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ id_titulo: "100001", data_emissao: "30/09/2026" }),
        receivableRow({ id_titulo: "100002", data_emissao: "01/10/2026" }),
        receivableRow({ id_titulo: "100003", data_emissao: "46296" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos.map((titulo) => titulo.numero)).toEqual(["100001"]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 3).descartes).toEqual([
      "ERP is the source",
    ]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 4).descartes).toEqual([
      "ERP is the source",
    ]);
  });
});

describe("cleanSpreadsheets: receivables", () => {
  it("returns each receivable in one format", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({
          id_titulo: "100007",
          id_cliente: " c012",
          num_pedido: "1001",
          parcela: "2 de 3",
          valor: "R$ 1.234,56",
          data_emissao: "2025-02-03",
          data_vencimento: "05-03-2025",
          data_pagamento: null,
          status: "EM ABERTO",
        }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos).toEqual([
      {
        arquivo: RECEIVABLES_FILE,
        linhaPlanilha: 2,
        numero: "100007",
        clienteCodigo: "C0012",
        pedidoErp: "1001",
        parcela: 2,
        valorCentavos: 123_456,
        emissao: "2025-02-03",
        vencimento: "2025-03-05",
        pagamento: null,
        status: "EM_ABERTO",
        divergente: false,
      },
    ]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 2).correcoes).toEqual(
      expect.arrayContaining([
        "client codes out of pattern",
        "currency symbol removed",
        "dates in different formats",
        "status written in different ways",
      ]),
    );
  });

  it("keeps a receivable without a client for DATA-04 to resolve", () => {
    const sheets = sheetsOf({ titulos: [receivableRow({ id_cliente: null })] });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos[0]?.clienteCodigo).toBeNull();
    expect(result.pendencias).toHaveLength(0);
  });

  it("marks a receivable with a payment date as paid", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ status: "Em aberto", data_pagamento: "04/03/2025" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos[0]?.status).toBe("PAGO");
    expect(reasonsAt(result, RECEIVABLES_FILE, 2).correcoes).toContain(
      "outdated status",
    );
  });

  it("sends a paid receivable without a payment date to the pending list", () => {
    const sheets = sheetsOf({
      titulos: [receivableRow({ status: "Pago", data_pagamento: null })],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos).toHaveLength(0);
    expect(result.pendencias).toEqual([
      expect.objectContaining({
        arquivo: RECEIVABLES_FILE,
        linhaPlanilha: 2,
        motivos: ["paid without payment date"],
      }),
    ]);
  });

  it("sends rows the rules cannot fix to the pending list once, with every reason", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ id_titulo: "100001", status: "Quitado" }),
        receivableRow({ id_titulo: "100002", data_vencimento: "31/02/2025" }),
        receivableRow({ id_titulo: "100003", valor: "1200 reais" }),
        receivableRow({
          id_titulo: "100004",
          parcela: "primeira",
          valor: "doze mil",
        }),
        receivableRow({ id_titulo: "100005", data_emissao: "março" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos).toHaveLength(0);
    expect(result.pendencias).toHaveLength(5);
    expect(reasonsAt(result, RECEIVABLES_FILE, 2).pendencias).toEqual([
      "unknown status",
    ]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 3).pendencias).toEqual([
      "unknown date format",
    ]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 4).pendencias).toEqual([
      "value written with words",
    ]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 5).pendencias).toEqual(
      expect.arrayContaining([
        "unknown installment",
        "value written with words",
      ]),
    );
    expect(reasonsAt(result, RECEIVABLES_FILE, 6).pendencias).toEqual([
      "unknown date format",
    ]);
  });

  it("keeps the original cells of a pending row", () => {
    const sheets = sheetsOf({
      titulos: [receivableRow({ status: "Quitado" })],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.pendencias[0]?.celulas.status).toEqual({
      kind: "text",
      value: "Quitado",
    });
  });
});

describe("cleanSpreadsheets: reason of a value that cannot be read", () => {
  it("tells a missing, a worded, and an unreadable value apart", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ id_titulo: "100001", valor: null }),
        receivableRow({ id_titulo: "100002", valor: "R$" }),
        receivableRow({ id_titulo: "100003", valor: "1200 reais" }),
        receivableRow({ id_titulo: "100004", valor: "1.2345" }),
        receivableRow({ id_titulo: "100005", valor: "1,2,3" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.pendencias).toHaveLength(5);
    expect(reasonsAt(result, RECEIVABLES_FILE, 2).pendencias).toEqual([
      "missing value",
    ]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 3).pendencias).toEqual([
      "missing value",
    ]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 4).pendencias).toEqual([
      "value written with words",
    ]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 5).pendencias).toEqual([
      "unreadable value",
    ]);
    expect(reasonsAt(result, RECEIVABLES_FILE, 6).pendencias).toEqual([
      "unreadable value",
    ]);
  });

  it("uses the same reasons for the unit price of an order item", () => {
    const sheets = sheetsOf({
      pedidos: [
        orderRow({ Produto: "P00010", "Preço Unit.": null }),
        orderRow({ Produto: "P00011", "Preço Unit.": "1.2345" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(reasonsAt(result, ORDERS_FILE, 2).pendencias).toEqual([
      "missing value",
    ]);
    expect(reasonsAt(result, ORDERS_FILE, 3).pendencias).toEqual([
      "unreadable value",
    ]);
  });

  it("cleans a receivable written as R$ -100", () => {
    const sheets = sheetsOf({
      titulos: [receivableRow({ valor: "R$ -100" })],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos[0]?.valorCentavos).toBe(-10_000);
    expect(reasonsAt(result, RECEIVABLES_FILE, 2).correcoes).toContain(
      "currency symbol removed",
    );
  });
});

describe("cleanSpreadsheets: clients", () => {
  it("returns the normalized code, the 14-digit CNPJ, and the name", () => {
    const sheets = sheetsOf({
      clientes: [
        clientRow({ "Cód.": "c012", CNPJ: 1_222_333_000_181 }),
        clientRow({ "Cód.": null, CNPJ: "45.723.174/0001-10" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.clientes).toEqual([
      {
        arquivo: CLIENTS_FILE,
        linhaPlanilha: 2,
        codigo: "C0012",
        cnpj: "01222333000181",
        nome: "Construtora Exemplo Ltda",
      },
      {
        arquivo: CLIENTS_FILE,
        linhaPlanilha: 3,
        codigo: null,
        cnpj: "45723174000110",
        nome: "Construtora Exemplo Ltda",
      },
    ]);
    expect(reasonsAt(result, CLIENTS_FILE, 2).correcoes).toEqual(
      expect.arrayContaining([
        "client codes out of pattern",
        "CNPJ in different formats",
      ]),
    );
  });

  it("sends a client without code or CNPJ and an invalid CNPJ to the pending list", () => {
    const sheets = sheetsOf({
      clientes: [
        clientRow({ "Cód.": null, CNPJ: null }),
        clientRow({ "Cód.": "C0003", CNPJ: "123.456" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.clientes).toHaveLength(0);
    expect(reasonsAt(result, CLIENTS_FILE, 2).pendencias).toEqual([
      "client without code or CNPJ",
    ]);
    expect(reasonsAt(result, CLIENTS_FILE, 3).pendencias).toEqual([
      "invalid CNPJ",
    ]);
  });
});

describe("cleanSpreadsheets: client code with another letter", () => {
  it("sends x12 to the pending list in the three files", () => {
    const sheets = sheetsOf({
      clientes: [clientRow({ "Cód.": "x12" })],
      pedidos: [orderRow({ Cliente: "x12" })],
      titulos: [receivableRow({ id_cliente: "x12" })],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.clientes).toHaveLength(0);
    expect(result.pedidos).toHaveLength(0);
    expect(result.titulos).toHaveLength(0);
    for (const file of [CLIENTS_FILE, ORDERS_FILE, RECEIVABLES_FILE]) {
      expect(reasonsAt(result, file, 2).pendencias).toEqual([
        "invalid client code",
      ]);
    }
  });

  it("still keeps a client name typed in the orders file", () => {
    const sheets = sheetsOf({
      pedidos: [orderRow({ Cliente: " Construtora Exemplo " })],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.pedidos).toHaveLength(1);
    expect(result.pedidos[0]).toMatchObject({
      clienteCodigo: null,
      clienteNome: "Construtora Exemplo",
    });
  });
});

describe("cleanSpreadsheets: order items", () => {
  it("returns each item with its total in cents and the cancelled flag", () => {
    const sheets = sheetsOf({
      pedidos: [
        orderRow({
          "Nº Pedido": 1001,
          Data: "03.02.2025",
          Cliente: "c001",
          Produto: " p00010 ",
          Qtd: 3,
          "Preço Unit.": 12.5,
          Status: "CANCELADO",
        }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.pedidos).toEqual([
      {
        arquivo: ORDERS_FILE,
        linhaPlanilha: 2,
        numero: "1001",
        linha: 1,
        data: "2025-02-03",
        clienteCodigo: "C0001",
        clienteNome: null,
        vendedorNome: "Paty",
        produto: "P00010",
        quantidade: 3,
        unidadeEscrita: null,
        precoUnitarioCentavos: 1_250,
        totalCentavos: 3_750,
        cancelado: true,
        divergente: false,
      },
    ]);
    expect(reasonsAt(result, ORDERS_FILE, 2).correcoes).toEqual(
      expect.arrayContaining([
        "dates in different formats",
        "status written in different ways",
      ]),
    );
  });

  it("keeps a client written by name for DATA-04 to link", () => {
    const sheets = sheetsOf({
      pedidos: [orderRow({ Cliente: " Construtora Exemplo " })],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.pedidos[0]).toMatchObject({
      clienteCodigo: null,
      clienteNome: "Construtora Exemplo",
    });
  });

  it("reads quantities with a decimal comma or a unit, and sends the others to the pending list", () => {
    const sheets = sheetsOf({
      pedidos: [
        orderRow({ Produto: "P00001", Qtd: "12,0" }),
        orderRow({ Produto: "P00002", Qtd: "10 cx" }),
        orderRow({ Produto: "P00003", Qtd: 0 }),
        orderRow({ Produto: "P00004", Qtd: "2,5" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(
      result.pedidos.map(({ quantidade, unidadeEscrita }) => ({
        quantidade,
        unidadeEscrita,
      })),
    ).toEqual([
      { quantidade: 12, unidadeEscrita: null },
      { quantidade: 10, unidadeEscrita: "cx" },
    ]);
    expect(reasonsAt(result, ORDERS_FILE, 2).correcoes).toContain(
      "values with a decimal comma",
    );
    expect(reasonsAt(result, ORDERS_FILE, 3).correcoes).toContain(
      "quantity written with a unit",
    );
    expect(reasonsAt(result, ORDERS_FILE, 4).pendencias).toEqual([
      "zero or fractional quantity",
    ]);
    expect(reasonsAt(result, ORDERS_FILE, 5).pendencias).toEqual([
      "zero or fractional quantity",
    ]);
  });

  it("sends an item without a product or with an unknown status to the pending list", () => {
    const sheets = sheetsOf({
      pedidos: [
        orderRow({ Produto: null }),
        orderRow({ Produto: "P00011", Status: "Devolvido" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.pedidos).toHaveLength(0);
    expect(reasonsAt(result, ORDERS_FILE, 2).pendencias).toEqual([
      "item without product",
    ]);
    expect(reasonsAt(result, ORDERS_FILE, 3).pendencias).toEqual([
      "unknown status",
    ]);
  });

  it("numbers the items of each order after removing duplicates, the same way on every run", () => {
    const sheets = sheetsOf({
      pedidos: [
        orderRow({ "Nº Pedido": 1001, Produto: "P00010" }),
        orderRow({ "Nº Pedido": 1001, Produto: "P00010" }),
        orderRow({ "Nº Pedido": 1002, Produto: "P00010" }),
        orderRow({ "Nº Pedido": 1001, Produto: "P00011" }),
      ],
    });

    const first = cleanSpreadsheets(sheets);
    const second = cleanSpreadsheets(sheets);

    expect(
      first.pedidos.map(({ numero, linha, linhaPlanilha }) => ({
        numero,
        linha,
        linhaPlanilha,
      })),
    ).toEqual([
      { numero: "1001", linha: 1, linhaPlanilha: 2 },
      { numero: "1002", linha: 1, linhaPlanilha: 4 },
      { numero: "1001", linha: 2, linhaPlanilha: 5 },
    ]);
    expect(second).toEqual(first);
  });
});

describe("cleanSpreadsheets: duplicates by key", () => {
  it("keeps the first of two equal receivables written differently", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ parcela: "1/2", valor: "1.234,56" }),
        receivableRow({ parcela: "1 de 2", valor: "1234.56" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos).toHaveLength(1);
    expect(result.titulos[0]).toMatchObject({
      linhaPlanilha: 2,
      divergente: false,
    });
    expect(reasonsAt(result, RECEIVABLES_FILE, 3).descartes).toEqual([
      "duplicate",
    ]);
  });

  it("marks the kept receivable as divergent when the values differ", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ valor: "85,00" }),
        receivableRow({ valor: "95,00" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos).toHaveLength(1);
    expect(result.titulos[0]?.divergente).toBe(true);
    expect(reasonsAt(result, RECEIVABLES_FILE, 3).descartes).toEqual([
      "divergent duplicate",
    ]);
  });

  it("marks the kept order item as divergent when the quantities differ", () => {
    const sheets = sheetsOf({
      pedidos: [orderRow({ Qtd: 10 }), orderRow({ Qtd: 12 })],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.pedidos).toHaveLength(1);
    expect(result.pedidos[0]).toMatchObject({
      linhaPlanilha: 2,
      quantidade: 10,
      divergente: true,
    });
    expect(reasonsAt(result, ORDERS_FILE, 3).descartes).toEqual([
      "divergent duplicate",
    ]);
  });

  it("keeps the kept row and the cells of a divergent receivable copy", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ valor: "85,00" }),
        receivableRow({ valor: "95,00" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.descartes).toEqual([
      {
        arquivo: RECEIVABLES_FILE,
        linhaPlanilha: 3,
        motivo: "divergent duplicate",
        duplicataDe: { arquivo: RECEIVABLES_FILE, linhaPlanilha: 2 },
        celulas: expect.objectContaining({
          id_titulo: { kind: "text", value: "100001" },
          valor: { kind: "text", value: "95,00" },
        }) as unknown,
      },
    ]);
  });

  it("keeps the kept row and the cells of a divergent order item copy", () => {
    const sheets = sheetsOf({
      pedidos: [orderRow({ Qtd: 10 }), orderRow({ Qtd: 12 })],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.descartes).toEqual([
      {
        arquivo: ORDERS_FILE,
        linhaPlanilha: 3,
        motivo: "divergent duplicate",
        duplicataDe: { arquivo: ORDERS_FILE, linhaPlanilha: 2 },
        celulas: expect.objectContaining({
          Qtd: { kind: "number", value: 12 },
        }) as unknown,
      },
    ]);
  });

  it("keeps only the file, row, and reason of an equal duplicate", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ valor: "85,00" }),
        receivableRow({ valor: "85,00" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.descartes).toEqual([
      { arquivo: RECEIVABLES_FILE, linhaPlanilha: 3, motivo: "duplicate" },
    ]);
  });

  it("treats two clients with the same CNPJ as one client", () => {
    const sheets = sheetsOf({
      clientes: [
        clientRow({ "Cód.": "C0001", CNPJ: "11.222.333/0001-81" }),
        clientRow({ "Cód.": "C0009", CNPJ: "11222333000181" }),
        clientRow({ "Cód.": "c001", CNPJ: null }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.clientes.map((cliente) => cliente.linhaPlanilha)).toEqual([
      2,
    ]);
    expect(reasonsAt(result, CLIENTS_FILE, 3).descartes).toEqual(["duplicate"]);
    expect(reasonsAt(result, CLIENTS_FILE, 4).descartes).toEqual(["duplicate"]);
  });

  it("never compares pending rows as duplicates", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ status: "Quitado" }),
        receivableRow({ status: "Pago" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);

    expect(result.titulos.map((titulo) => titulo.linhaPlanilha)).toEqual([3]);
    expect(result.descartes).toHaveLength(0);
    expect(result.pendencias).toHaveLength(1);
  });
});

describe("summarizeCleaning", () => {
  it("counts corrections, discards, and pending rows by problem type", () => {
    const sheets = sheetsOf({
      titulos: [
        receivableRow({ id_titulo: "100001", status: "PAGO" }),
        receivableRow({ id_titulo: "100002", status: "pago " }),
        receivableRow({ id_titulo: "100003", status: "Estornado" }),
        receivableRow({ id_titulo: "100004", status: "Quitado" }),
      ],
    });

    const result = cleanSpreadsheets(sheets);
    const summary = summaryOf(sheets, result, RECEIVABLES_FILE);

    expect(summary.corrigidas).toBe(2);
    expect(summary.correcoes["status written in different ways"]).toBe(2);
    expect(summary.descartes["reversed receivable"]).toBe(1);
    expect(summary.pendencias["unknown status"]).toBe(1);
  });
});

describe("cleanSpreadsheets: same files, same result", () => {
  it("gives the same result twice and does not change the rows it receives", () => {
    const sheets = sheetsOf({
      clientes: [
        clientRow({ "Cód.": "c012", CNPJ: 1_222_333_000_181 }),
        clientRow({ "Cód.": "C0013", CNPJ: "01222333000181" }),
        clientRow({ "Cód.": null, CNPJ: null }),
        { "Cód.": "TOTAL" },
      ],
      pedidos: [
        orderRow({ "Nº Pedido": 1001, Produto: "P00010", Qtd: "12,0" }),
        orderRow({ "Nº Pedido": 1001, Produto: "P00010", Qtd: 3 }),
        orderRow({ "Nº Pedido": 1002, Produto: "P00011", Data: 45700 }),
        orderRow({ "Nº Pedido": 1001, Produto: "P00012" }),
        orderRow({ Produto: null }),
        orderRow({ "Nº Pedido": 1003, Cliente: " Construtora Exemplo " }),
      ],
      titulos: [
        receivableRow({ id_titulo: "100001", valor: "R$ 1.234,56" }),
        receivableRow({ id_titulo: "100001", parcela: "1 de 1" }),
        receivableRow({ id_titulo: "100002", status: "Estornado" }),
        receivableRow({ id_titulo: "100003", data_emissao: "01/10/2026" }),
        receivableRow({
          id_titulo: "100004",
          status: "em aberto",
          data_pagamento: "04/03/2025",
        }),
        receivableRow({ id_titulo: "100005", data_pagamento: null }),
      ],
    });
    const before = structuredClone(sheets);

    const first = cleanSpreadsheets(sheets);
    const second = cleanSpreadsheets(sheets);

    expect(second).toEqual(first);
    expect(sheets).toEqual(before);
    // The sample really goes through every path, so the comparison means something.
    expect(first.clientes.length).toBeGreaterThan(0);
    expect(first.pedidos.some((item) => item.divergente)).toBe(true);
    expect(first.correcoes.length).toBeGreaterThan(0);
    expect(first.descartes.length).toBeGreaterThan(0);
    expect(first.pendencias.length).toBeGreaterThan(0);
  });
});
