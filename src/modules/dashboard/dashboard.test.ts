import { describe, expect, it, vi } from "vitest";

import {
  DashboardService,
  variacaoPercentual,
  weekContaining,
} from "./dashboard.service.js";
import type {
  ClientPlacementRecord,
  ClientRevenueRecord,
  DashboardRepository,
  OverdueClientRecord,
  OverdueGroupRecord,
  RiskCountsRecord,
  WeekRange,
} from "./dashboard.service.js";

// 2026-11-30T14:00:00Z is Monday 2026-11-30, 11:00 in Recife.
const MONDAY_MORNING = new Date("2026-11-30T14:00:00.000Z");

interface FakeData {
  revenueByWeek?: Record<string, ClientRevenueRecord[]>;
  placements?: ClientPlacementRecord[];
  names?: Record<string, string>;
  overdue?: OverdueGroupRecord[];
  overdueClients?: OverdueClientRecord[];
  risk?: RiskCountsRecord;
  lastSync?: Date | null;
}

function weekKey(week: WeekRange): string {
  return `${week.inicio}/${week.fim}`;
}

function fakeRepository(data: FakeData = {}) {
  const revenueOf = (week: WeekRange) =>
    data.revenueByWeek?.[weekKey(week)] ?? [];
  const repository = {
    revenueByClient: vi.fn((week: WeekRange) =>
      Promise.resolve(revenueOf(week)),
    ),
    revenueTotal: vi.fn((week: WeekRange) =>
      Promise.resolve(
        revenueOf(week).reduce(
          (total, { faturamentoCentavos }) => total + faturamentoCentavos,
          0,
        ),
      ),
    ),
    findClientPlacements: vi.fn((ids: string[]) =>
      Promise.resolve(
        (data.placements ?? []).filter(({ id }) => ids.includes(id)),
      ),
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

  it("returns 0 for the same revenue, never -0", () => {
    expect(Object.is(variacaoPercentual(5_000, 5_000), 0)).toBe(true);
    expect(Object.is(variacaoPercentual(99_999_999, 100_000_000), 0)).toBe(
      true,
    );
  });

  it("returns null when the previous week had no revenue", () => {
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
    expect(repository.revenueByClient).toHaveBeenCalledWith({
      inicio: "2026-11-23",
      fim: "2026-11-29",
    });
  });

  it("sums the week, compares it with the previous one, and splits it by salesperson and by state", async () => {
    const { service } = serviceWith({
      revenueByWeek: {
        [week]: [
          { clienteId: "c1", faturamentoCentavos: 100_000 },
          { clienteId: "c2", faturamentoCentavos: 300_000 },
          { clienteId: "c3", faturamentoCentavos: 300_000 },
          { clienteId: "c4", faturamentoCentavos: 400_000 },
        ],
        [previous]: [{ clienteId: "c1", faturamentoCentavos: 1_000_000 }],
      },
      placements: [
        { id: "c1", codigoVendedor: "Ana Souza", uf: "PE" },
        { id: "c2", codigoVendedor: "Bruno Lima", uf: "BA" },
        { id: "c3", codigoVendedor: "Ana Souza", uf: "PB" },
        { id: "c4", codigoVendedor: "Bruno Lima", uf: "PB" },
      ],
      names: { "Ana Souza": "Ana Souza" },
    });

    const summary = await service.weeklySummary({ data: "2026-11-26" });

    expect(summary).toMatchObject({
      semana: { inicio: "2026-11-23", fim: "2026-11-29" },
      faturamentoCentavos: 1_100_000,
      semanaAnterior: {
        inicio: "2026-11-16",
        fim: "2026-11-22",
        faturamentoCentavos: 1_000_000,
      },
      variacaoPercentual: 10,
    });
    expect(summary.porVendedor).toEqual([
      {
        codigoVendedor: "Bruno Lima",
        vendedorNome: null,
        faturamentoCentavos: 700_000,
      },
      {
        codigoVendedor: "Ana Souza",
        vendedorNome: "Ana Souza",
        faturamentoCentavos: 400_000,
      },
    ]);
    expect(summary.porUf).toEqual([
      { uf: "PB", faturamentoCentavos: 700_000 },
      { uf: "BA", faturamentoCentavos: 300_000 },
      { uf: "PE", faturamentoCentavos: 100_000 },
    ]);
  });

  it("breaks revenue ties by salesperson code and by state", async () => {
    const { service } = serviceWith({
      revenueByWeek: {
        [week]: [
          { clienteId: "c1", faturamentoCentavos: 500 },
          { clienteId: "c2", faturamentoCentavos: 500 },
        ],
      },
      placements: [
        { id: "c1", codigoVendedor: "Zeca", uf: "RN" },
        { id: "c2", codigoVendedor: "Alice", uf: "AL" },
      ],
    });

    const summary = await service.weeklySummary({ data: "2026-11-26" });

    expect(summary.porVendedor.map((item) => item.codigoVendedor)).toEqual([
      "Alice",
      "Zeca",
    ]);
    expect(summary.porUf.map((item) => item.uf)).toEqual(["AL", "RN"]);
  });

  it("returns empty lists and no variation for a week without revenue", async () => {
    const { service, repository } = serviceWith();

    const summary = await service.weeklySummary({ data: "2026-11-26" });

    expect(summary).toMatchObject({
      faturamentoCentavos: 0,
      semanaAnterior: { faturamentoCentavos: 0 },
      variacaoPercentual: null,
      porVendedor: [],
      porUf: [],
    });
    expect(repository.findClientPlacements).not.toHaveBeenCalled();
  });

  it("counts overdue clients as of today, whatever week is asked for", async () => {
    const { service, repository } = serviceWith({
      overdue: [
        {
          clienteId: "c1",
          vencidoCentavos: 30_000,
          vencimentoMaisAntigo: "2026-10-31",
        },
        {
          clienteId: "c2",
          vencidoCentavos: 40_000,
          vencimentoMaisAntigo: "2026-11-29",
        },
      ],
    });

    const summary = await service.weeklySummary({ data: "2026-09-30" });

    expect(summary.clientesEmAtraso).toEqual({
      quantidade: 2,
      vencidoCentavos: 70_000,
    });
    expect(repository.overdueByClient).toHaveBeenCalledWith("2026-11-30");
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
        vendedorNome: null,
        vencidoCentavos: 50_000,
        maiorAtrasoDias: 30,
      },
      {
        cliente: { id: "c3", codigoErp: "C0003", razaoSocial: "Gama Ltda" },
        vendedorNome: null,
        vencidoCentavos: 50_000,
        maiorAtrasoDias: 30,
      },
      {
        cliente: { id: "c2", codigoErp: "C0002", razaoSocial: "Beta Ltda" },
        vendedorNome: "Ana Souza",
        vencidoCentavos: 20_000,
        maiorAtrasoDias: 30,
      },
      {
        cliente: { id: "c1", codigoErp: "C0001", razaoSocial: "Alfa Ltda" },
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

  it.each(["", "   "])(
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
