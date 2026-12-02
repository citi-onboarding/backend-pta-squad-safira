import { describe, expect, it, vi } from "vitest";

import type { Database } from "../database/create-database.js";
import {
  findInvoicedOrderNumbers,
  findUnbilledOrderCandidates,
  findUnpaidReceivables,
} from "./unpaid-receivables.js";

// The database is an external dependency: these tests check which rows each
// query asks for and how it returns them. The PostgreSQL behavior is covered
// by src/modules/orders/orders-credit.integration.test.ts.

function fakeDatabase(rows: { titulo?: unknown[]; pedido?: unknown[] }) {
  const titulo = { findMany: vi.fn(() => Promise.resolve(rows.titulo ?? [])) };
  const pedido = { findMany: vi.fn(() => Promise.resolve(rows.pedido ?? [])) };
  return {
    database: { titulo, pedido } as unknown as Database,
    titulo,
    pedido,
  };
}

const clienteIds = ["cliente-1", "cliente-2"];

describe("findUnpaidReceivables", () => {
  it("asks for the clients' unpaid ERP receivables and returns the due day as YYYY-MM-DD", async () => {
    const { database, titulo } = fakeDatabase({
      titulo: [
        {
          clienteId: "cliente-1",
          numero: "NF-1",
          parcela: 1,
          valorCentavos: 100_000,
          vencimento: new Date("2026-12-10T00:00:00.000Z"),
          status: "EM_ABERTO",
          origem: "ERP",
        },
      ],
    });

    const receivables = await findUnpaidReceivables(database, clienteIds);

    expect(titulo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          clienteId: { in: clienteIds },
          status: { not: "PAGO" },
          origem: "ERP",
        },
      }),
    );
    expect(receivables).toEqual([
      {
        clienteId: "cliente-1",
        numero: "NF-1",
        parcela: 1,
        valorCentavos: 100_000,
        vencimento: "2026-12-10",
        status: "EM_ABERTO",
        origem: "ERP",
      },
    ]);
  });
});

describe("findUnbilledOrderCandidates", () => {
  it("asks for the clients' orders that reserve credit", async () => {
    const order = {
      id: "pedido-1",
      clienteId: "cliente-1",
      status: "ENVIADO_AO_ERP",
      numeroErp: "5001",
      totalCentavos: 300_000,
    };
    const { database, pedido } = fakeDatabase({ pedido: [order] });

    const orders = await findUnbilledOrderCandidates(database, clienteIds);

    expect(pedido.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          clienteId: { in: clienteIds },
          status: {
            in: expect.arrayContaining([
              "ENVIANDO",
              "ENVIADO_AO_ERP",
              "AGUARDANDO_FINANCEIRO",
              "APROVADO",
            ]),
          },
        },
      }),
    );
    expect(orders).toEqual([order]);
  });
});

describe("findInvoicedOrderNumbers", () => {
  it("asks for ERP receivables by order number regardless of client or payment status", async () => {
    const { database, titulo } = fakeDatabase({
      titulo: [{ pedidoErp: "5001" }, { pedidoErp: "5002" }],
    });

    const numbers = await findInvoicedOrderNumbers(database, ["5001", "5002"]);

    expect(titulo.findMany).toHaveBeenCalledWith({
      where: { origem: "ERP", pedidoErp: { in: ["5001", "5002"] } },
      select: { pedidoErp: true },
      distinct: ["pedidoErp"],
    });
    expect(numbers).toEqual(["5001", "5002"]);
  });
});
