import { describe, expect, it, vi } from "vitest";

import {
  DashboardService,
  variacaoPercentual,
  weekContaining,
} from "./dashboard.service.js";
import type {
  DashboardRepository,
  OverdueClientRecord,
  OverdueGroupRecord,
  OverdueSummaryRecord,
  PlacementSalesRecord,
  RiskCountsRecord,
  WeekRange,
} from "./dashboard.service.js";

// 2026-11-30T14:00:00Z is Monday 2026-11-30, 11:00 in Recife.
const MONDAY_MORNING = new Date("2026-11-30T14:00:00.000Z");

interface FakeData {
  /** Sales of each week by the client's salesperson and state. */
  salesByWeek?: Record<string, PlacementSalesRecord[]>;
  names?: Record<string, string>;
  overdue?: OverdueGroupRecord[];
  overdueSummary?: OverdueSummaryRecord;
  overdueClients?: OverdueClientRecord[];
  risk?: RiskCountsRecord;
  lastSync?: Date | null;
}

function weekKey(week: WeekRange): string {
  return `${week.inicio}/${week.fim}`;
}

function fakeRepository(data: FakeData = {}) {
  const salesOf = (week: WeekRange) => data.salesByWeek?.[weekKey(week)] ?? [];
  const repository = {
    salesByPlacement: vi.fn((week: WeekRange, previous: WeekRange) =>
      Promise.resolve({
        placements: salesOf(week),
        previousCentavos: salesOf(previous).reduce(
          (total, { vendasCentavos }) => total + vendasCentavos,
          0,
        ),
      }),
    ),
    findSalespersonNames: vi.fn((codes: string[]) =>
      Promise.resolve(
        new Map(
          Object.entries(data.names ?? {}).filter(([code]) =>
            codes.includes(code),
          ),
        ),
      ),
    ),
    overdueByClient: vi.fn((_hoje: string, _codigoVendedor?: string) =>
      Promise.resolve(data.overdue ?? []),
    ),
    overdueSummary: vi.fn((_hoje: string) =>
      Promise.resolve(
        data.overdueSummary ?? { quantidade: 0, vencidoCentavos: 0 },
      ),
    ),
    findOverdueClients: vi.fn((ids: string[]) =>
      Promise.resolve(
        (data.overdueClients ?? []).filter(({ id }) => ids.includes(id)),
      ),
    ),
    latestRiskCounts: vi.fn(() =>
      Promise.resolve(data.risk ?? { alto: 0, medio: 0, calculadoEm: null }),
    ),
    lastCompleteReceivablesSync: vi.fn(() =>
      Promise.resolve(data.lastSync ?? null),
    ),
  } satisfies DashboardRepository;
  return repository;
}

function serviceWith(data: FakeData = {}, now = MONDAY_MORNING) {
  const repository = fakeRepository(data);
  return { repository, service: new DashboardService(repository, () => now) };
}

describe("weekContaining", () => {
  it("finds the Monday-to-Sunday week of a Thursday and the week before it", () => {
    expect(weekContaining("2026-11-26")).toEqual({
      semana: { inicio: "2026-11-23", fim: "2026-11-29" },
      semanaAnterior: { inicio: "2026-11-16", fim: "2026-11-22" },
    });
  });

  it("keeps a Sunday in the week that started on the Monday before", () => {
    expect(weekContaining("2026-11-29").semana).toEqual({
      inicio: "2026-11-23",
      fim: "2026-11-29",
    });
  });

  it("starts the week on the Monday itself", () => {
    expect(weekContaining("2026-11-30").semana).toEqual({
      inicio: "2026-11-30",
      fim: "2026-12-06",
    });
  });

  it("crosses months and years", () => {
    expect(weekContaining("2027-01-01")).toEqual({
      semana: { inicio: "2026-12-28", fim: "2027-01-03" },
      semanaAnterior: { inicio: "2026-12-21", fim: "2026-12-27" },
    });
  });
});

describe("variacaoPercentual", () => {
  it("returns the growth in percent", () => {
    expect(variacaoPercentual(112_500, 100_000)).toBe(12.5);
  });

  it("rounds a long fraction to one decimal place", () => {
    expect(variacaoPercentual(200, 300)).toBe(-33.3);
    expect(variacaoPercentual(380_000, 140_000)).toBe(171.4);
  });

  it("rounds an exact half away from zero", () => {
    // ±0.05% is exactly half of the first decimal place.
    expect(variacaoPercentual(100_050, 100_000)).toBe(0.1);
    expect(variacaoPercentual(99_950, 100_000)).toBe(-0.1);
  });

  it("returns 0 for the same sales, never -0", () => {
    expect(Object.is(variacaoPercentual(5_000, 5_000), 0)).toBe(true);
    expect(Object.is(variacaoPercentual(99_999_999, 100_000_000), 0)).toBe(
      true,
    );
  });

  it("returns null when the previous week had no sales", () => {
    expect(variacaoPercentual(5_000, 0)).toBeNull();
    expect(variacaoPercentual(0, 0)).toBeNull();
  });

  it("returns null when a credit note made the previous week negative", () => {
    // (10000 − (−5000)) ÷ (−5000) would give −300: growth shown as a fall.
    expect(variacaoPercentual(10_000, -5_000)).toBeNull();
    expect(variacaoPercentual(10_000, -1)).toBeNull();
  });
});

describe("DashboardService.weeklySummary", () => {
  const week = "2026-11-23/2026-11-29";
  const previous = "2026-11-16/2026-11-22";

  it("uses the week of today in Recife when no date is given", async () => {
    // Monday 01:30 UTC is still Sunday 2026-11-29, 22:30, in Recife.
    const { service, repository } = serviceWith(
      {},
      new Date("2026-11-30T01:30:00.000Z"),
    );

    const summary = await service.weeklySummary({});

    expect(summary.semana).toEqual({
      inicio: "2026-11-23",
      fim: "2026-11-29",
    });
    expect(repository.salesByPlacement).toHaveBeenCalledWith(
      { inicio: "2026-11-23", fim: "2026-11-29" },
      { inicio: "2026-11-16", fim: "2026-11-22" },
    );
  });

  it("sums the week, compares it with the previous one, and splits it by salesperson and by state", async () => {
    const { service } = serviceWith({
      salesByWeek: {
        [week]: [
          {
            codigoVendedor: "Ana Souza",
            uf: "PE",
            vendasCentavos: 100_000,
          },
          {
            codigoVendedor: "Bruno Lima",
            uf: "BA",
            vendasCentavos: 300_000,
          },
          {
            codigoVendedor: "Ana Souza",
            uf: "PB",
            vendasCentavos: 300_000,
          },
          {
            codigoVendedor: "Bruno Lima",
            uf: "PB",
            vendasCentavos: 400_000,
          },
        ],
        [previous]: [
          {
            codigoVendedor: "Ana Souza",
            uf: "PE",
            vendasCentavos: 1_000_000,
          },
        ],
      },
      names: { "Ana Souza": "Ana Souza" },
    });

    const summary = await service.weeklySummary({ data: "2026-11-26" });

    expect(summary).toMatchObject({
      semana: { inicio: "2026-11-23", fim: "2026-11-29" },
      vendasCentavos: 1_100_000,
      semanaAnterior: {
        inicio: "2026-11-16",
        fim: "2026-11-22",
        vendasCentavos: 1_000_000,
      },
      variacaoPercentual: 10,
    });
    expect(summary.porVendedor).toEqual([
      {
        codigoVendedor: "Bruno Lima",
        vendedorNome: null,
        vendasCentavos: 700_000,
      },
      {
        codigoVendedor: "Ana Souza",
        vendedorNome: "Ana Souza",
        vendasCentavos: 400_000,
      },
    ]);
    expect(summary.porUf).toEqual([
      { uf: "PB", vendasCentavos: 700_000 },
      { uf: "BA", vendasCentavos: 300_000 },
      { uf: "PE", vendasCentavos: 100_000 },
    ]);
  });

  it("breaks sales ties by salesperson code and by state", async () => {
    const { service } = serviceWith({
      salesByWeek: {
        [week]: [
          { codigoVendedor: "Zeca", uf: "RN", vendasCentavos: 500 },
          { codigoVendedor: "Alice", uf: "AL", vendasCentavos: 500 },
        ],
      },
    });

    const summary = await service.weeklySummary({ data: "2026-11-26" });

    expect(summary.porVendedor.map((item) => item.codigoVendedor)).toEqual([
      "Alice",
      "Zeca",
    ]);
    expect(summary.porUf.map((item) => item.uf)).toEqual(["AL", "RN"]);
  });

  it("takes the week's sales from the same rows as the lists, so they always add up to it", async () => {
    const { service } = serviceWith({
      salesByWeek: {
        [week]: [
          {
            codigoVendedor: "Ana Souza",
            uf: "PE",
            vendasCentavos: 250_000,
          },
          {
            codigoVendedor: "Ana Souza",
            uf: "BA",
            vendasCentavos: 50_000,
          },
          // A credit note larger than the receivables of an order known only from them.
          {
            codigoVendedor: "Bruno Lima",
            uf: "PE",
            vendasCentavos: -20_000,
          },
        ],
      },
    });

    const summary = await service.weeklySummary({ data: "2026-11-26" });

    const sum = (items: { vendasCentavos: number }[]) =>
      items.reduce((total, item) => total + item.vendasCentavos, 0);
    expect(summary.vendasCentavos).toBe(280_000);
    expect(sum(summary.porVendedor)).toBe(280_000);
    expect(sum(summary.porUf)).toBe(280_000);
  });

  it("returns empty lists and no variation for a week without sales", async () => {
    const { service } = serviceWith();

    const summary = await service.weeklySummary({ data: "2026-11-26" });

    expect(summary).toMatchObject({
      vendasCentavos: 0,
      semanaAnterior: { vendasCentavos: 0 },
      variacaoPercentual: null,
      porVendedor: [],
      porUf: [],
    });
  });

  it("counts overdue clients as of today, whatever week is asked for, in the database", async () => {
    const { service, repository } = serviceWith({
      overdueSummary: { quantidade: 2, vencidoCentavos: 70_000 },
    });

    const summary = await service.weeklySummary({ data: "2026-09-30" });

    expect(summary.clientesEmAtraso).toEqual({
      quantidade: 2,
      vencidoCentavos: 70_000,
    });
    expect(repository.overdueSummary).toHaveBeenCalledWith("2026-11-30");
    // No row per overdue client just to count them.
    expect(repository.overdueByClient).not.toHaveBeenCalled();
  });

  it("reports no risk and no sync before any was recorded", async () => {
    const { service } = serviceWith();

    const summary = await service.weeklySummary({});

    expect(summary.clientesEmRisco).toEqual({
      alto: 0,
      medio: 0,
      calculadoEm: null,
    });
    expect(summary.ultimaSincronizacao).toEqual({ titulosEm: null });
  });

  it("reports the latest risk counts and the last complete receivables sync", async () => {
    const { service } = serviceWith({
      risk: {
        alto: 3,
        medio: 5,
        calculadoEm: new Date("2026-11-27T06:00:00.000Z"),
      },
      lastSync: new Date("2026-11-30T13:05:00.000Z"),
    });

    const summary = await service.weeklySummary({});

    expect(summary.clientesEmRisco).toEqual({
      alto: 3,
      medio: 5,
      calculadoEm: "2026-11-27T06:00:00.000Z",
    });
    expect(summary.ultimaSincronizacao).toEqual({
      titulosEm: "2026-11-30T13:05:00.000Z",
    });
  });
});

describe("DashboardService.overdueClients", () => {
  const overdue: OverdueGroupRecord[] = [
    {
      clienteId: "c1",
      vencidoCentavos: 10_000,
      vencimentoMaisAntigo: "2026-11-25",
    },
    {
      clienteId: "c2",
      vencidoCentavos: 20_000,
      vencimentoMaisAntigo: "2026-10-31",
    },
    {
      clienteId: "c3",
      vencidoCentavos: 50_000,
      vencimentoMaisAntigo: "2026-10-31",
    },
    {
      clienteId: "c4",
      vencidoCentavos: 50_000,
      vencimentoMaisAntigo: "2026-10-31",
    },
  ];
  const overdueClients: OverdueClientRecord[] = [
    {
      id: "c1",
      codigoErp: "C0001",
      razaoSocial: "Alfa Ltda",
      codigoVendedor: "Ana Souza",
    },
    {
      id: "c2",
      codigoErp: "C0002",
      razaoSocial: "Beta Ltda",
      codigoVendedor: "Ana Souza",
    },
    {
      id: "c3",
      codigoErp: "C0003",
      razaoSocial: "Gama Ltda",
      codigoVendedor: "Bruno Lima",
    },
    {
      id: "c4",
      codigoErp: "C0004",
      razaoSocial: "Delta Ltda",
      codigoVendedor: "Bruno Lima",
    },
  ];

  it("lists the largest delay first, then the largest amount, then the company name", async () => {
    const { service } = serviceWith({
      overdue,
      overdueClients,
      names: { "Ana Souza": "Ana Souza" },
    });

    const list = await service.overdueClients({});

    expect(list.itens).toEqual([
      {
        cliente: { id: "c4", codigoErp: "C0004", razaoSocial: "Delta Ltda" },
        codigoVendedor: "Bruno Lima",
        vendedorNome: null,
        vencidoCentavos: 50_000,
        maiorAtrasoDias: 30,
      },
      {
        cliente: { id: "c3", codigoErp: "C0003", razaoSocial: "Gama Ltda" },
        codigoVendedor: "Bruno Lima",
        vendedorNome: null,
        vencidoCentavos: 50_000,
        maiorAtrasoDias: 30,
      },
      {
        cliente: { id: "c2", codigoErp: "C0002", razaoSocial: "Beta Ltda" },
        codigoVendedor: "Ana Souza",
        vendedorNome: "Ana Souza",
        vencidoCentavos: 20_000,
        maiorAtrasoDias: 30,
      },
      {
        cliente: { id: "c1", codigoErp: "C0001", razaoSocial: "Alfa Ltda" },
        codigoVendedor: "Ana Souza",
        vendedorNome: "Ana Souza",
        vencidoCentavos: 10_000,
        maiorAtrasoDias: 5,
      },
    ]);
  });

  it("passes the salesperson filter and today in Recife to the repository", async () => {
    const { service, repository } = serviceWith();

    await service.overdueClients({ vendedor: "Bruno Lima" });

    expect(repository.overdueByClient).toHaveBeenCalledWith(
      "2026-11-30",
      "Bruno Lima",
    );
  });

  // The query schema trims the filter, so a blank one arrives here empty.
  it.each([""])(
    "treats the salesperson filter %j as no filter",
    async (vendedor) => {
      const { service, repository } = serviceWith();

      await service.overdueClients({ vendedor });

      expect(repository.overdueByClient).toHaveBeenCalledWith(
        "2026-11-30",
        undefined,
      );
    },
  );

  it("returns an empty list without loading clients when nothing is overdue", async () => {
    const { service, repository } = serviceWith();

    await expect(service.overdueClients({})).resolves.toEqual({ itens: [] });
    expect(repository.findOverdueClients).not.toHaveBeenCalled();
  });
});
