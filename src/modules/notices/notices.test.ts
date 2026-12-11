import { describe, expect, it, vi } from "vitest";

import { noticesSchema } from "./notices.schemas.js";
import { NoticesService } from "./notices.service.js";
import type {
  ContractNoticeSource,
  NoticesRepository,
  WaitingOrderRecord,
} from "./notices.service.js";

type ContractItem = Awaited<
  ReturnType<ContractNoticeSource["listContracts"]>
>[number];

const client = {
  id: "20000000-0000-4000-8000-000000000002",
  codigoErp: "C9002",
  razaoSocial: "Revenda Exemplo ME",
};

function contractItem(
  numero: string,
  overrides: Partial<ContractItem> = {},
): ContractItem {
  return {
    id: `10000000-0000-4000-8000-0000000000${numero.slice(-2)}`,
    numero,
    cliente: client,
    inicio: "2026-01-15",
    fim: "2027-01-14",
    avisoPrevioDias: 30,
    antecedenciaAvisoDias: 30,
    renovacaoAutomatica: false,
    temAditivo: false,
    dataLimiteAviso: "2026-12-15",
    situacao: "AVISAR",
    diasAteDataLimite: 7,
    avisoTratadoEm: null,
    avisoTratadoPorNome: null,
    ...overrides,
  };
}

function waitingOrder(
  numero: number,
  aguardandoDesde: string,
): WaitingOrderRecord {
  return {
    id: `50000000-0000-4000-8000-0000000000${String(numero).padStart(2, "0")}`,
    numero,
    cliente: client,
    vendedor: {
      id: "30000000-0000-4000-8000-000000000002",
      nome: "Carlos Vendedor",
    },
    totalCentavos: 125_000,
    aguardandoDesde: new Date(aguardandoDesde),
  };
}

// Friday 2026-12-04 in Recife, 15:00 local.
const friday = "2026-12-04T18:00:00Z";
const monday = new Date("2026-12-07T15:00:00Z");
const tuesday = new Date("2026-12-08T15:00:00Z");

function serviceWith({
  contracts = [],
  orders = [],
  now = tuesday,
}: {
  contracts?: ContractItem[];
  orders?: WaitingOrderRecord[];
  now?: Date;
}) {
  const source = {
    listContracts: vi
      .fn<ContractNoticeSource["listContracts"]>()
      .mockResolvedValue(contracts),
  } satisfies ContractNoticeSource;
  const repository = {
    listOrdersWaitingForFinance: vi
      .fn<NoticesRepository["listOrdersWaitingForFinance"]>()
      .mockResolvedValue(orders),
  } satisfies NoticesRepository;
  return new NoticesService(source, repository, () => now);
}

describe("NoticesService contract notices", () => {
  it("keeps only unhandled AVISAR and PRAZO_DE_AVISO_VENCIDO contracts, in the list order", async () => {
    const handledAt = "2026-12-01T14:00:00.000Z";
    const contracts = [
      contractItem("CT-EX-01", { situacao: "PRAZO_DE_AVISO_VENCIDO" }),
      contractItem("CT-EX-02", {
        situacao: "PRAZO_DE_AVISO_VENCIDO",
        avisoTratadoEm: handledAt,
        avisoTratadoPorNome: "Fernanda Cavalcanti",
      }),
      contractItem("CT-EX-03"),
      contractItem("CT-EX-04", {
        avisoTratadoEm: handledAt,
        avisoTratadoPorNome: "Fernanda Cavalcanti",
      }),
      contractItem("CT-EX-05", { situacao: "EM_DIA" }),
      contractItem("CT-EX-06", { situacao: "VENCIDO" }),
      contractItem("CT-EX-07"),
    ];

    const result = noticesSchema.parse(await serviceWith({ contracts }).list());

    expect(result.contratos).toEqual([
      contracts[0],
      contracts[2],
      contracts[6],
    ]);
  });
});

describe("NoticesService orders waiting for finance", () => {
  it("leaves out an order that waited one business day", async () => {
    const result = await serviceWith({
      orders: [waitingOrder(1, friday)],
      now: monday,
    }).list();

    expect(result.pedidos).toEqual([]);
  });

  it("lists an order on the second business day, across a weekend", async () => {
    const result = noticesSchema.parse(
      await serviceWith({ orders: [waitingOrder(1, friday)] }).list(),
    );

    expect(result.pedidos).toEqual([
      {
        id: "50000000-0000-4000-8000-000000000001",
        numero: 1,
        cliente: client,
        vendedor: {
          id: "30000000-0000-4000-8000-000000000002",
          nome: "Carlos Vendedor",
        },
        totalCentavos: 125_000,
        aguardandoDesde: "2026-12-04T18:00:00.000Z",
      },
    ]);
  });

  it("starts the count on the Recife date of the entry", async () => {
    // Thursday 2026-12-03 23:30 in Recife, already Friday in UTC.
    const result = await serviceWith({
      orders: [waitingOrder(1, "2026-12-04T02:30:00Z")],
      now: monday,
    }).list();

    expect(result.pedidos.map(({ numero }) => numero)).toEqual([1]);
  });

  it("reads today on the Recife calendar", async () => {
    // Monday 2026-12-07 23:00 in Recife, already Tuesday in UTC.
    const result = await serviceWith({
      orders: [waitingOrder(1, friday)],
      now: new Date("2026-12-08T02:00:00Z"),
    }).list();

    expect(result.pedidos).toEqual([]);
  });

  it("lists the longest wait first, then by number", async () => {
    const orders = [
      waitingOrder(3, friday),
      waitingOrder(1, "2026-12-02T12:00:00Z"),
      waitingOrder(2, friday),
    ];

    const result = await serviceWith({ orders }).list();

    expect(result.pedidos.map(({ numero }) => numero)).toEqual([1, 2, 3]);
  });
});
