import { describe, expect, it, vi } from "vitest";

import {
  customerPageSchema,
  customerProfileSchema,
} from "./customers.schemas.js";
import type {
  CustomerRecord,
  CustomerRiskRecord,
  CustomerSearchCriteria,
  ReceivableRecord,
  UnbilledOrderRecord,
} from "./customers.service.js";
import { CustomersService } from "./customers.service.js";

// 27/11/2026, noon in Recife.
const now = new Date("2026-11-27T15:00:00Z");

const exemplo: CustomerRecord = {
  id: "0f8b3c2a-1d4e-4f5a-8b9c-0d1e2f3a4b5c",
  codigoErp: "C9001",
  razaoSocial: "Construtora Exemplo Ltda",
  cnpj: "11222333000181",
  cidade: "Recife",
  uf: "PE",
  segmento: "Construtora",
  status: "ATIVO",
  codigoVendedor: "V01",
  limiteCreditoCentavos: 2_000_000,
};

const semNome: CustomerRecord = {
  ...exemplo,
  id: "5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
  codigoErp: "C9002",
  razaoSocial: "Elétrica Sem Vendedor ME",
  cnpj: "44555666000199",
  codigoVendedor: "V09",
  limiteCreditoCentavos: 1_000_000,
};

const receivables: ReceivableRecord[] = [
  {
    clienteId: exemplo.id,
    numero: "NF-2001",
    parcela: 1,
    valorCentavos: 500_000,
    vencimento: "2026-12-05",
    status: "EM_ABERTO",
    origem: "ERP",
  },
  {
    clienteId: exemplo.id,
    numero: "NF-1201",
    parcela: 2,
    valorCentavos: 300_000,
    vencimento: "2026-11-17",
    status: "VENCIDO",
    origem: "ERP",
  },
  {
    clienteId: semNome.id,
    numero: "NF-3001",
    parcela: 1,
    valorCentavos: 1_250_000,
    vencimento: "2026-12-20",
    status: "EM_ABERTO",
    origem: "ERP",
  },
];

function createService({
  customers = [exemplo, semNome],
  total = customers.length,
  unbilledOrders = [],
  invoicedOrderNumbers = [],
  lastReceivableIssueDate = null,
  latestRisk = null,
  contracts = [],
  at = now,
}: {
  customers?: CustomerRecord[];
  total?: number;
  unbilledOrders?: UnbilledOrderRecord[];
  invoicedOrderNumbers?: string[];
  lastReceivableIssueDate?: Date | null;
  latestRisk?: CustomerRiskRecord | null;
  at?: Date;
  contracts?: { inicio: string; fim: string }[];
} = {}) {
  const repository = {
    findContractTerms: vi.fn(() => Promise.resolve(contracts)),
    search: vi.fn((_criteria: CustomerSearchCriteria) =>
      Promise.resolve({ customers, total }),
    ),
    findById: vi.fn((id: string, filter: { codigosVendedor?: string[] }) =>
      Promise.resolve(
        customers.find(
          (customer) =>
            customer.id === id &&
            (filter.codigosVendedor === undefined ||
              filter.codigosVendedor.includes(customer.codigoVendedor)),
        ) ?? null,
      ),
    ),
    findUnpaidReceivables: vi.fn((customerIds: string[]) =>
      Promise.resolve(
        receivables.filter((receivable) =>
          customerIds.includes(receivable.clienteId),
        ),
      ),
    ),
    findUnbilledOrderCandidates: vi.fn((customerIds: string[]) =>
      Promise.resolve(
        unbilledOrders.filter((order) => customerIds.includes(order.clienteId)),
      ),
    ),
    findInvoicedOrderNumbers: vi.fn((_customerIds: string[]) =>
      Promise.resolve(invoicedOrderNumbers),
    ),
    findSalespersonNames: vi.fn((codes: string[]) =>
      Promise.resolve(
        new Map(codes.includes("V01") ? [["V01", "Patrícia Lima"]] : []),
      ),
    ),
    findLastCompleteSyncs: vi.fn(() =>
      Promise.resolve({
        clientesEm: new Date("2026-11-27T14:00:00Z"),
        titulosEm: null,
      }),
    ),
    findLastReceivableIssueDate: vi.fn((_customerId: string) =>
      Promise.resolve(lastReceivableIssueDate),
    ),
    findLatestRisk: vi.fn((_customerId: string) => Promise.resolve(latestRisk)),
  };

  return {
    service: new CustomersService(repository, () => at),
    repository,
  };
}

describe("expired contract in the customer profile", () => {
  const expired = { inicio: "2026-01-01", fim: "2026-11-26" };
  const current = { inicio: "2026-11-01", fim: "2026-11-27" };
  const renewal = { inicio: "2026-12-01", fim: "2027-11-30" };

  it.each([
    { label: "no contract", contracts: [], expected: null },
    { label: "current contract", contracts: [current], expected: null },
    {
      label: "expired and current contracts",
      contracts: [expired, current],
      expected: null,
    },
    {
      label: "latest of two expired contracts",
      contracts: [expired, { inicio: "2025-01-01", fim: "2025-12-31" }],
      expected: expired.fim,
    },
    { label: "future renewal", contracts: [expired, renewal], expected: null },
    {
      label: "expiry without renewal",
      contracts: [expired],
      expected: expired.fim,
    },
  ])(
    "returns the expiry decision for $label",
    async ({ contracts, expected }) => {
      const { service } = createService({ contracts });
      expect(await service.getProfile({}, exemplo.id)).toHaveProperty(
        "contratoVencidoEm",
        expected,
      );
    },
  );

  it("uses the Recife date when UTC has crossed midnight", async () => {
    const contracts = [current];
    const beforeMidnight = createService({
      contracts,
      at: new Date("2026-11-28T02:59:59Z"),
    });
    const afterMidnight = createService({
      contracts,
      at: new Date("2026-11-28T03:00:00Z"),
    });
    expect(
      await beforeMidnight.service.getProfile({}, exemplo.id),
    ).toHaveProperty("contratoVencidoEm", null);
    expect(
      await afterMidnight.service.getProfile({}, exemplo.id),
    ).toHaveProperty("contratoVencidoEm", current.fim);
  });

  it("requires a nullable calendar date in the profile schema", async () => {
    const { service } = createService();
    const profile = { ...(await service.getProfile({}, exemplo.id)) };
    Reflect.deleteProperty(profile, "contratoVencidoEm");
    for (const value of [null, expired.fim]) {
      expect(
        customerProfileSchema.safeParse({
          ...profile,
          contratoVencidoEm: value,
        }).success,
      ).toBe(true);
    }
    expect(customerProfileSchema.safeParse(profile).success).toBe(false);
    expect(
      customerProfileSchema.safeParse({
        ...profile,
        contratoVencidoEm: "2026-02-30",
      }).success,
    ).toBe(false);
  });
});

describe("CustomersService.search", () => {
  it("passes the portfolio filter and the first page to the repository", async () => {
    const { service, repository } = createService();

    await service.search({ codigosVendedor: ["V01"] }, { pagina: 1 });

    expect(repository.search).toHaveBeenCalledWith({
      filter: { codigosVendedor: ["V01"] },
      skip: 0,
      take: 60,
    });
  });

  it("skips the clients of the previous pages", async () => {
    const { service, repository } = createService();

    await service.search({}, { pagina: 3 });

    expect(repository.search).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 120, take: 60 }),
    );
  });

  it("treats a blank term as no search", async () => {
    const { service, repository } = createService();

    await service.search({}, { busca: "   ", pagina: 1 });

    expect(repository.search).toHaveBeenCalledWith({
      filter: {},
      skip: 0,
      take: 60,
    });
  });

  it("searches a trimmed term by name or code only when it has letters", async () => {
    const { service, repository } = createService();

    await service.search({}, { busca: " C0001 ", pagina: 1 });

    expect(repository.search).toHaveBeenCalledWith(
      expect.objectContaining({ texto: "C0001", digitosCnpj: undefined }),
    );
  });

  it.each([
    ["11.222.333/0001-81", "11222333000181"],
    ["11222333000181", "11222333000181"],
    ["112", "112"],
    ["11 222 333", "11222333"],
  ])("also searches the CNPJ digits of %s", async (term, digits) => {
    const { service, repository } = createService();

    await service.search({}, { busca: term, pagina: 1 });

    expect(repository.search).toHaveBeenCalledWith(
      expect.objectContaining({ texto: term, digitosCnpj: digits }),
    );
  });

  it("does not search the CNPJ with fewer than 3 digits", async () => {
    const { service, repository } = createService();

    await service.search({}, { busca: "11", pagina: 1 });

    expect(repository.search).toHaveBeenCalledWith(
      expect.objectContaining({ texto: "11", digitosCnpj: undefined }),
    );
  });

  it("returns the page with the available credit and the salesperson name of each client", async () => {
    const { service } = createService({ total: 61 });

    const page = await service.search({}, { pagina: 1 });

    expect(customerPageSchema.parse(page)).toEqual({
      itens: [
        {
          id: exemplo.id,
          codigoErp: "C9001",
          razaoSocial: "Construtora Exemplo Ltda",
          cnpj: "11222333000181",
          cidade: "Recife",
          uf: "PE",
          status: "ATIVO",
          codigoVendedor: "V01",
          vendedorNome: "Patrícia Lima",
          limiteDisponivelCentavos: 1_200_000,
        },
        {
          id: semNome.id,
          codigoErp: "C9002",
          razaoSocial: "Elétrica Sem Vendedor ME",
          cnpj: "44555666000199",
          cidade: "Recife",
          uf: "PE",
          status: "ATIVO",
          codigoVendedor: "V09",
          vendedorNome: null,
          limiteDisponivelCentavos: -250_000,
        },
      ],
      total: 61,
      pagina: 1,
      tamanhoPagina: 60,
    });
  });

  it("returns an empty page without loading receivables when nothing matches", async () => {
    const { service, repository } = createService({ customers: [] });

    const page = await service.search({}, { busca: "nada", pagina: 1 });

    expect(page).toEqual({ itens: [], total: 0, pagina: 1, tamanhoPagina: 60 });
    expect(repository.findUnpaidReceivables).not.toHaveBeenCalled();
  });
});

describe("CustomersService with unbilled orders (BACK-07)", () => {
  const enviado: UnbilledOrderRecord = {
    clienteId: exemplo.id,
    id: "3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a01",
    status: "ENVIADO_AO_ERP",
    numeroErp: "5001",
    totalCentavos: 200_000,
  };
  const enviando: UnbilledOrderRecord = {
    clienteId: exemplo.id,
    id: "3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a02",
    status: "ENVIANDO",
    numeroErp: null,
    totalCentavos: 100_000,
  };

  it("deducts the unbilled orders from the available credit in the list", async () => {
    const { service, repository } = createService({
      unbilledOrders: [enviado, enviando],
    });

    const page = await service.search({}, { pagina: 1 });

    // 2,000,000 − 500,000 − 300,000 − 200,000 − 100,000.
    expect(page.itens[0]?.limiteDisponivelCentavos).toBe(900_000);
    expect(page.itens[1]?.limiteDisponivelCentavos).toBe(-250_000);
    expect(repository.findUnbilledOrderCandidates).toHaveBeenCalledWith([
      exemplo.id,
      semNome.id,
    ]);
  });

  it("shows the same available credit and the unbilled orders amount in the profile", async () => {
    const { service } = createService({ unbilledOrders: [enviado, enviando] });

    const profile = await service.getProfile({}, exemplo.id);

    expect(profile?.credito).toEqual({
      limiteCreditoCentavos: 2_000_000,
      emAbertoCentavos: 500_000,
      vencidoCentavos: 300_000,
      pedidosNaoFaturadosCentavos: 300_000,
      limiteDisponivelCentavos: 900_000,
    });
  });

  it("does not deduct an order that a receivable already mentions", async () => {
    const { service } = createService({
      unbilledOrders: [enviado],
      invoicedOrderNumbers: ["5001"],
    });

    const profile = await service.getProfile({}, exemplo.id);

    expect(profile?.credito.pedidosNaoFaturadosCentavos).toBe(0);
    expect(profile?.credito.limiteDisponivelCentavos).toBe(1_200_000);
  });
});

describe("CustomersService.getProfile", () => {
  it("looks the client up inside the portfolio and answers null outside it", async () => {
    const { service, repository } = createService();

    const profile = await service.getProfile(
      { codigosVendedor: ["V02"] },
      exemplo.id,
    );

    expect(profile).toBeNull();
    expect(repository.findById).toHaveBeenCalledWith(exemplo.id, {
      codigosVendedor: ["V02"],
    });
  });

  it("returns the client data, credit position, overdue receivables, and data freshness", async () => {
    const { service } = createService();

    const profile = await service.getProfile(
      { codigosVendedor: ["V01"] },
      exemplo.id,
    );

    expect(customerProfileSchema.parse(profile)).toEqual({
      contratoVencidoEm: null,
      id: exemplo.id,
      codigoErp: "C9001",
      razaoSocial: "Construtora Exemplo Ltda",
      cnpj: "11222333000181",
      cidade: "Recife",
      uf: "PE",
      segmento: "Construtora",
      status: "ATIVO",
      codigoVendedor: "V01",
      vendedorNome: "Patrícia Lima",
      credito: {
        limiteCreditoCentavos: 2_000_000,
        emAbertoCentavos: 500_000,
        vencidoCentavos: 300_000,
        pedidosNaoFaturadosCentavos: 0,
        limiteDisponivelCentavos: 1_200_000,
      },
      titulosVencidos: [
        {
          numero: "NF-1201",
          parcela: 2,
          valorCentavos: 300_000,
          vencimento: "2026-11-17",
          diasEmAtraso: 10,
        },
      ],
      ultimoPedidoEm: null,
      // No churn risk was calculated for this client.
      risco: null,
      ultimaSincronizacao: {
        clientesEm: "2026-11-27T14:00:00.000Z",
        titulosEm: null,
      },
    });
  });
});

describe("CustomersService.getProfile last order (RN-17)", () => {
  it("shows the latest receivable issue date of the client as the last order", async () => {
    const { service, repository } = createService({
      lastReceivableIssueDate: new Date("2026-11-20T00:00:00.000Z"),
    });

    const profile = await service.getProfile({}, exemplo.id);

    expect(profile?.ultimoPedidoEm).toBe("2026-11-20T00:00:00.000Z");
    expect(repository.findLastReceivableIssueDate).toHaveBeenCalledWith(
      exemplo.id,
    );
  });

  it("shows no last order for a client without receivables", async () => {
    const { service } = createService({ lastReceivableIssueDate: null });

    const profile = await service.getProfile({}, exemplo.id);

    expect(profile?.ultimoPedidoEm).toBeNull();
  });
});

describe("CustomersService.getProfile churn risk (RN-20)", () => {
  it("shows the client's most recent calculation", async () => {
    const { service, repository } = createService({
      latestRisk: {
        faixa: "ALTO",
        motivoPrincipal: "Está há 75 dias sem comprar.",
        calculadoEm: new Date("2026-12-07T09:00:00Z"),
      },
    });

    const profile = await service.getProfile({}, exemplo.id);

    expect(customerProfileSchema.parse(profile).risco).toEqual({
      faixa: "ALTO",
      motivoPrincipal: "Está há 75 dias sem comprar.",
      calculadoEm: "2026-12-07T09:00:00.000Z",
    });
    expect(repository.findLatestRisk).toHaveBeenCalledWith(exemplo.id);
  });

  it("shows the BAIXO band too", async () => {
    const { service } = createService({
      latestRisk: {
        faixa: "BAIXO",
        motivoPrincipal: "Compra com regularidade.",
        calculadoEm: new Date("2026-12-07T09:00:00Z"),
      },
    });

    const profile = await service.getProfile({}, exemplo.id);

    expect(profile?.risco?.faixa).toBe("BAIXO");
  });

  it("shows no risk when none was calculated", async () => {
    const { service } = createService({ latestRisk: null });

    const profile = await service.getProfile({}, exemplo.id);

    expect(profile?.risco).toBeNull();
  });
});

describe("CustomersService with a covered portfolio", () => {
  const both = { codigosVendedor: ["V01", "V09"] };

  it("searches both portfolios", async () => {
    const { service, repository } = createService();

    await service.search(both, { pagina: 1 });

    expect(repository.search).toHaveBeenCalledWith(
      expect.objectContaining({ filter: both }),
    );
  });

  it("opens the profile of a client of the covered portfolio only", async () => {
    const { service } = createService();

    await expect(service.getProfile(both, semNome.id)).resolves.toMatchObject({
      codigoVendedor: "V09",
    });
    await expect(
      service.getProfile({ codigosVendedor: ["V01"] }, semNome.id),
    ).resolves.toBeNull();
  });
});
