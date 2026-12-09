import { describe, expect, it, vi } from "vitest";

import {
  addCalendarDays,
  type ChurnReceivable,
} from "../../shared/churn/churn-features.js";
import { syntheticModel } from "../../shared/churn/churn-test-doubles.js";
import { recalcularRisco } from "./churn.service.js";
import {
  churnFixture,
  dayMs,
  historyRun,
  receivableRun,
  runAt,
} from "./churn-test-doubles.js";

function title(
  clienteId: string,
  pedidoErp: string,
  emissao: string,
  origem: ChurnReceivable["origem"] = "ERP",
): ChurnReceivable {
  return {
    clienteId,
    pedidoErp,
    emissao,
    vencimento: emissao,
    pagamento: emissao,
    valorCentavos: 10_000,
    origem,
  };
}

function recalculate(fixture: ReturnType<typeof churnFixture>) {
  return recalcularRisco({
    repository: fixture.repository,
    logger: fixture.logger,
    model: syntheticModel(),
    now: () => runAt,
  });
}

describe("churn calculation readiness", () => {
  it.each([
    {
      name: "the historical load is missing",
      coverage: [receivableRun()],
      diagnostic: /histor/i,
    },
    {
      name: "the historical load is unfinished",
      coverage: [
        historyRun({ terminouEm: null, resultado: "EM_ANDAMENTO" }),
        receivableRun(),
      ],
      diagnostic: /histor/i,
    },
    {
      name: "the full receivable sync is missing",
      coverage: [historyRun()],
      diagnostic: /sync|receivables?/i,
    },
    {
      name: "only incremental receivable coverage exists",
      coverage: [
        historyRun(),
        receivableRun({ relatorio: { modo: "INCREMENTAL" } }),
      ],
      diagnostic: /sync|receivables?/i,
    },
    {
      name: "the full receivable run reports unresolved rows",
      coverage: [historyRun(), receivableRun({ pendencias: 1, erros: 1 })],
      diagnostic: /sync|receivables?/i,
    },
    {
      name: "a receivable synchronization is writing pages",
      coverage: [
        historyRun(),
        receivableRun(),
        receivableRun({
          iniciouEm: runAt,
          terminouEm: null,
          resultado: "EM_ANDAMENTO",
        }),
      ],
      diagnostic: /sync|receivables?/i,
    },
  ])("keeps previous risk when $name", async ({ coverage, diagnostic }) => {
    const previous = {
      calculadoEm: new Date(runAt.getTime() - 7 * dayMs),
      versaoModelo: "previous-model",
    };
    const fixture = churnFixture({ coverage, previous: [previous] });

    await recalculate(fixture);

    expect(fixture.transaction.saveScores).not.toHaveBeenCalled();
    expect(fixture.committed).toEqual([previous]);
    const logs = JSON.stringify([
      ...fixture.logger.info.mock.calls,
      ...fixture.logger.warn.mock.calls,
    ]);
    expect(logs).toMatch(diagnostic);
    expect(logs).not.toContain("synthetic-active-a");
  });

  it("waits for a new successful full sync after an unresolved partial run", async () => {
    const coverage = [
      historyRun(),
      receivableRun(),
      receivableRun({
        iniciouEm: new Date("2026-12-02T10:00:00Z"),
        terminouEm: new Date("2026-12-02T10:01:00Z"),
        resultado: "PARCIAL",
        pendencias: 1,
        relatorio: { modo: "INCREMENTAL" },
      }),
      receivableRun({
        iniciouEm: new Date("2026-12-03T10:00:00Z"),
        terminouEm: new Date("2026-12-03T10:01:00Z"),
        relatorio: { modo: "INCREMENTAL" },
      }),
    ];
    const previous = {
      calculadoEm: new Date(runAt.getTime() - 7 * dayMs),
      versaoModelo: "previous-model",
    };
    const fixture = churnFixture({ coverage, previous: [previous] });

    await recalculate(fixture);
    expect(fixture.transaction.saveScores).not.toHaveBeenCalled();
    expect(fixture.committed).toEqual([previous]);

    coverage.push(
      receivableRun({
        iniciouEm: new Date("2026-12-04T10:00:00Z"),
        terminouEm: new Date("2026-12-04T10:01:00Z"),
      }),
    );
    await recalculate(fixture);
    expect(fixture.transaction.saveScores).toHaveBeenCalledOnce();
  });

  it("discards source reads interrupted by a receivable sync", async () => {
    const coverage = [historyRun(), receivableRun()];
    const fixture = churnFixture({ coverage });
    const source = await fixture.transaction.readScoringSource("2026-12-08");
    fixture.transaction.readScoringSource.mockImplementationOnce(() => {
      coverage.push(
        receivableRun({
          iniciouEm: runAt,
          terminouEm: new Date(runAt.getTime() + 1),
          relatorio: { modo: "INCREMENTAL" },
        }),
      );
      return Promise.resolve(source);
    });

    await recalculate(fixture);

    expect(fixture.transaction.saveScores).not.toHaveBeenCalled();
    expect(fixture.logger.warn).toHaveBeenCalledWith(
      { reason: "receivable-sync-changed" },
      "Churn calculation skipped",
    );
  });

  it.each([
    { modo: "INCREMENTAL", itensAlterados: 1 },
    { falhaTipo: "EXECUCAO_INTERROMPIDA" },
  ] as const)(
    "requires a new full baseline after a failed sync with %j",
    async (relatorio) => {
      const coverage = [
        historyRun(),
        receivableRun(),
        receivableRun({
          iniciouEm: new Date("2026-12-02T10:00:00Z"),
          terminouEm: new Date("2026-12-02T10:01:00Z"),
          resultado: "FALHA",
          relatorio,
        }),
      ];
      const fixture = churnFixture({ coverage });

      await recalculate(fixture);

      expect(fixture.transaction.saveScores).not.toHaveBeenCalled();
      expect(fixture.logger.warn).toHaveBeenCalledWith(
        { reason: "interrupted-receivable-sync" },
        "Churn calculation skipped",
      );
      coverage.push(
        receivableRun({
          iniciouEm: new Date("2026-12-03T10:00:00Z"),
          terminouEm: new Date("2026-12-03T10:01:00Z"),
        }),
      );
      await recalculate(fixture);
      expect(fixture.transaction.saveScores).toHaveBeenCalledOnce();
    },
  );
});

describe("churn calculation freshness", () => {
  it("skips a real calculation just inside the six-day window", async () => {
    const fixture = churnFixture({
      previous: [
        {
          calculadoEm: new Date(runAt.getTime() - 6 * dayMs + 1),
          versaoModelo: "previous-model",
        },
      ],
    });

    await recalculate(fixture);

    expect(fixture.transaction.saveScores).not.toHaveBeenCalled();
  });

  it("allows a new calculation at the six-day boundary", async () => {
    const fixture = churnFixture({
      previous: [
        {
          calculadoEm: new Date(runAt.getTime() - 6 * dayMs),
          versaoModelo: "previous-model",
        },
      ],
    });

    await recalculate(fixture);

    expect(fixture.transaction.saveScores).toHaveBeenCalledOnce();
  });

  it("ignores a recent seed when deciding whether the first calculation is due", async () => {
    const fixture = churnFixture({
      previous: [
        { calculadoEm: new Date("2026-12-08T03:00:00Z"), versaoModelo: "seed" },
      ],
    });

    await recalculate(fixture);

    expect(fixture.transaction.saveScores).toHaveBeenCalledOnce();
  });
});

describe("churn calculation output", () => {
  it("uses one real timestamp and the Recife calendar day for the batch", async () => {
    const fixture = churnFixture({
      source: {
        clientes: [
          { id: "synthetic-a", segmento: "Synthetic retail", uf: "PE" },
          { id: "synthetic-b", segmento: "Synthetic retail", uf: "PE" },
        ],
        titulos: [],
        spreadsheetPaymentCutoff: null,
      },
    });
    const now = vi.fn(() => new Date(runAt.getTime() + 1000));
    now.mockReturnValueOnce(runAt);

    await recalcularRisco({
      repository: fixture.repository,
      model: syntheticModel(),
      now,
    });

    expect(fixture.transaction.readScoringSource).toHaveBeenCalledWith(
      "2026-12-08",
    );
    expect(fixture.transaction.saveScores).toHaveBeenCalledOnce();
    const saved = fixture.transaction.saveScores.mock.calls[0]?.[0];
    expect(
      saved?.toSorted((left, right) =>
        left.clienteId.localeCompare(right.clienteId),
      ),
    ).toMatchObject([
      {
        clienteId: "synthetic-a",
        calculadoEm: runAt,
        versaoModelo: "synthetic-model",
      },
      {
        clienteId: "synthetic-b",
        calculadoEm: runAt,
        versaoModelo: "synthetic-model",
      },
    ]);
  });

  it("assigns the no-purchase result and direct high risk to regular customers at 90 days or more", async () => {
    const fixture = churnFixture({
      source: {
        clientes: [
          {
            id: "synthetic-no-purchase",
            segmento: "Synthetic retail",
            uf: "PE",
          },
          { id: "synthetic-day-90", segmento: "Synthetic retail", uf: "PE" },
          { id: "synthetic-day-91", segmento: "Synthetic industry", uf: "PE" },
        ],
        titulos: [
          title("synthetic-day-90", "order-90", "2026-09-09"),
          title("synthetic-day-91", "order-91", "2026-09-08"),
        ],
        spreadsheetPaymentCutoff: null,
      },
    });

    await recalculate(fixture);

    const saved = fixture.transaction.saveScores.mock.calls[0]?.[0];
    expect(
      saved?.toSorted((left, right) =>
        left.clienteId.localeCompare(right.clienteId),
      ),
    ).toMatchObject([
      {
        clienteId: "synthetic-day-90",
        probabilidade: 1,
        faixa: "ALTO",
        motivoPrincipal: "Está há 90 dias sem comprar.",
      },
      {
        clienteId: "synthetic-day-91",
        probabilidade: 1,
        faixa: "ALTO",
        motivoPrincipal: "Está há 91 dias sem comprar.",
      },
      {
        clienteId: "synthetic-no-purchase",
        probabilidade: 0,
        faixa: "BAIXO",
        motivoPrincipal: "Ainda não há compras para calcular o risco.",
      },
    ]);
  });

  it.each([
    { segmento: "Synthetic retail", recency: 89, direct: false },
    { segmento: "Synthetic retail", recency: 90, direct: true },
    { segmento: "desconhecido", recency: 89, direct: false },
    { segmento: "desconhecido", recency: 90, direct: true },
    { segmento: "  cOnStRuToRa  ", recency: 90, direct: false },
    { segmento: "Construtora", recency: 179, direct: false },
    { segmento: "Construtora", recency: 180, direct: true },
    { segmento: "Construtora", recency: 181, direct: true },
  ])(
    "scores $segmento at $recency days of inactivity",
    async ({ segmento, recency, direct }) => {
      const clienteId = "synthetic-buyer";
      const fixture = churnFixture({
        source: {
          clientes: [{ id: clienteId, segmento, uf: "PE" }],
          titulos: [
            title(clienteId, "order", addCalendarDays("2026-12-08", -recency)),
          ],
          spreadsheetPaymentCutoff: null,
        },
      });

      await recalculate(fixture);

      const expected = direct
        ? {
            faixa: "ALTO",
            probabilidade: 1,
            motivoPrincipal: `Está há ${String(recency)} dias sem comprar.`,
          }
        : {
            faixa: "MEDIO",
            probabilidade: 0.5,
            motivoPrincipal:
              "Risco calculado pelo histórico de compras e pagamentos.",
          };
      expect(fixture.transaction.saveScores.mock.calls[0]?.[0]).toMatchObject([
        expected,
      ]);
    },
  );

  it.each([
    {
      name: "logs the effective spreadsheet payment limit after the seven-day allowance",
      latestPayment: "2026-11-30",
      effectiveLimit: "2026-11-23",
    },
    {
      name: "caps a future spreadsheet payment limit at the Recife cutoff in the log",
      latestPayment: "2027-01-01",
      effectiveLimit: "2026-12-08",
    },
  ])("$name", async ({ latestPayment, effectiveLimit }) => {
    const clienteId = "synthetic-buyer";
    const fixture = churnFixture({
      source: {
        clientes: [{ id: clienteId, segmento: "Synthetic retail", uf: "PE" }],
        titulos: [title(clienteId, "order", "2026-11-20", "PLANILHA")],
        spreadsheetPaymentCutoff: latestPayment,
      },
    });

    await recalculate(fixture);

    expect(fixture.logger.info).toHaveBeenCalledWith(
      { spreadsheetPaymentCutoff: effectiveLimit },
      expect.any(String),
    );
  });

  it("uses billed purchases as of the Recife cutoff and maps an inactive segment to unknown", async () => {
    const clienteId = "synthetic-buyer";
    const fixture = churnFixture({
      source: {
        clientes: [
          { id: clienteId, segmento: " Cliente Bloqueada ", uf: "PE" },
        ],
        titulos: [
          title(clienteId, "legacy-order", "2026-09-30", "PLANILHA"),
          title(clienteId, "erp-order", "2026-11-28"),
          title(clienteId, "erp-order", "2026-11-29"),
          title(clienteId, "future-order", "2026-12-09"),
        ],
        spreadsheetPaymentCutoff: "2026-09-30",
      },
    });

    await recalcularRisco({
      repository: fixture.repository,
      model: syntheticModel({ compras90Dias: 1, "segmento=desconhecido": 1 }),
      now: () => runAt,
    });

    const saved = fixture.transaction.saveScores.mock.calls[0]?.[0]?.[0];
    expect(saved?.probabilidade).toBeCloseTo(1 / (1 + Math.exp(-3)), 9);
    expect(saved?.motivoPrincipal).toBe("Fez 2 pedido(s) nos últimos 90 dias.");
  });
});
