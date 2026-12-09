import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  addCalendarDays,
  type ChurnReceivable,
} from "../../../src/shared/churn/churn-features.js";
import {
  buildChurnDataset,
  type ChurnDatasetInput,
} from "../build-churn-dataset.js";
import { runChurnDataset } from "../run-churn-dataset.js";

type Customer = ChurnDatasetInput["clientes"][number];
type Dataset = ReturnType<typeof buildChurnDataset>;

function title(
  clienteId: string,
  pedidoErp: string,
  emissao: string,
  changes: Partial<ChurnReceivable> = {},
): ChurnReceivable {
  return {
    clienteId,
    pedidoErp,
    emissao,
    vencimento: emissao,
    pagamento: emissao,
    valorCentavos: 100,
    origem: "ERP",
    status: changes.pagamento === null ? "EM_ABERTO" : "PAGO",
    ...changes,
  };
}

function customer(id: string, changes: Partial<Customer> = {}): Customer {
  return {
    id,
    segmento: "Retail",
    uf: "PE",
    ...changes,
  };
}

function input(
  titulos: ChurnReceivable[],
  changes: Partial<ChurnDatasetInput> = {},
): ChurnDatasetInput {
  return {
    clientes: [...new Set(titulos.map(({ clienteId }) => clienteId))].map(
      (id) => customer(id),
    ),
    titulos,
    spreadsheetPaymentCutoff: null,
    coberturaInicio: "2025-01-01",
    coberturaFim: "2027-02-01",
    ...changes,
  };
}

function rowsAt({ linhas }: Dataset, dataCorte: string) {
  return linhas.filter((row) => row.dataCorte === dataCorte);
}

describe("churn dataset features and labels", () => {
  it("groups October installments per customer and retains each title value", () => {
    const dataset = buildChurnDataset(
      input([
        title("a", "legacy", "2026-09-29"),
        title("a", "september-30", "2026-09-30", { valorCentavos: 200 }),
        title("a", "shared", "2026-10-01", { valorCentavos: 400 }),
        title("a", "shared", "2026-10-01", { valorCentavos: 300 }),
        title("a", "shared", "2026-10-02", { valorCentavos: 300 }),
        title("b", "shared", "2026-10-12"),
      ]),
    );

    expect(rowsAt(dataset, "2026-10-31")).toMatchObject([
      {
        clienteId: "a",
        compras90Dias: 3,
        ticketMedioCentavos: 433,
        diasDesdeUltimaCompra: 30,
      },
      {
        clienteId: "b",
        compras90Dias: 1,
        ticketMedioCentavos: 100,
        intervaloMedioDias: null,
      },
    ]);
  });

  it("requires six fully observed months and 90 observed days after a cutoff", () => {
    const dataset = buildChurnDataset(
      input(
        [
          title("a", "first", "2025-01-02"),
          title("a", "current", "2025-07-30"),
        ],
        {
          coberturaInicio: "2025-01-02",
          coberturaFim: "2025-11-29",
        },
      ),
    );

    expect(dataset.porCorte).toEqual([
      { dataCorte: "2025-07-31", linhas: 1, positivos: 1 },
      { dataCorte: "2025-08-31", linhas: 1, positivos: 1 },
    ]);
  });

  it("uses inclusive day windows and compares the two three-month revenue periods", () => {
    const dataset = buildChurnDataset(
      input([
        title("a", "over-365", "2025-08-31"),
        title("a", "edge-365", "2025-09-01"),
        title("a", "over-180", "2026-03-04"),
        title("a", "edge-180", "2026-03-05"),
        title("a", "over-90", "2026-06-02"),
        title("a", "edge-90", "2026-06-03"),
        title("a", "cutoff", "2026-08-31"),
        title("b", "only", "2026-08-31"),
      ]),
    );

    expect(rowsAt(dataset, "2026-08-31")).toMatchObject([
      {
        clienteId: "a",
        compras90Dias: 2,
        compras180Dias: 4,
        compras365Dias: 6,
        variacaoFaturamentoPct: 50,
        ticketMedioCentavos: 100,
        intervaloMedioDias: 72.8,
      },
      {
        clienteId: "b",
        variacaoFaturamentoPct: null,
        intervaloMedioDias: null,
      },
    ]);
  });

  it("keeps future purchases, installments, and payments out of historical features", () => {
    const titles = [
      title("a", "old", "2026-06-01"),
      title("a", "unpaid", "2026-08-01", {
        vencimento: "2026-08-10",
        pagamento: null,
      }),
      title("a", "last", "2026-08-31"),
    ];
    const before = buildChurnDataset(input(titles));
    const after = buildChurnDataset(
      input([
        ...titles.map<ChurnReceivable>((row) =>
          row.pedidoErp === "unpaid"
            ? { ...row, pagamento: "2026-09-02", status: "PAGO" }
            : row,
        ),
        title("a", "old", "2026-09-05", { valorCentavos: 9_999 }),
        title("a", "new", "2026-09-10", { valorCentavos: 9_999 }),
      ]),
    );

    expect(rowsAt(before, "2026-08-31")).toMatchObject([
      {
        compras90Dias: 2,
        ticketMedioCentavos: 100,
        percentualTitulosPagosComAtraso: 0,
        valorVencidoCentavos: 100,
        rotulo: 1,
      },
    ]);
    expect(rowsAt(after, "2026-08-31")).toEqual(
      rowsAt(before, "2026-08-31").map((row) => ({ ...row, rotulo: 0 })),
    );
  });

  it("uses current customer attributes and measures payments in the preceding 365 days", () => {
    const dataset = buildChurnDataset(
      input(
        [
          title("a", "outside", "2025-08-01", {
            vencimento: "2025-08-10",
            pagamento: "2025-08-31",
          }),
          title("a", "late", "2026-08-01", {
            vencimento: "2026-08-01",
            pagamento: "2026-08-11",
          }),
          title("a", "on-time", "2026-08-20"),
          title("a", "due-today", "2026-08-31", { pagamento: null }),
          title("b", "current", "2026-08-20"),
        ],
        {
          clientes: [
            customer("a", { segmento: "Indústria", uf: "AL" }),
            customer("b", { segmento: " Revenda " }),
          ],
        },
      ),
    );

    expect(rowsAt(dataset, "2026-08-31")).toMatchObject([
      {
        clienteId: "a",
        percentualTitulosPagosComAtraso: 50,
        diasMediosAtraso: 10,
        valorVencidoCentavos: 0,
        segmento: "indústria",
        uf: "AL",
      },
      { clienteId: "b", segmento: "revenda", uf: "PE", diasMediosAtraso: null },
    ]);
  });

  it.each(["Inativo", "  Cliente BLOQUEADA  "])(
    "replaces the status segment %j with unknown",
    (segmento) => {
      const dataset = buildChurnDataset(
        input([title("a", "order", "2026-08-20")], {
          clientes: [customer("a", { segmento, uf: "AL" })],
        }),
      );

      expect(rowsAt(dataset, "2026-08-31")).toMatchObject([
        { segmento: "desconhecido", uf: "AL" },
      ]);
    },
  );

  it("uses the day-90 purchase boundary, the strict 60-day baseline, and historical eligibility", () => {
    const dataset = buildChurnDataset(
      input([
        title("bought-on-cutoff", "new", "2026-08-31"),
        title("exactly-60", "last", "2026-07-02"),
        title("exactly-61", "last", "2026-07-01"),
        title("exactly-61", "returns-on-day-90", "2026-09-29"),
        title("inactive", "last", "2026-06-02"),
        title("never", "after-cutoff", "2026-09-01"),
      ]),
    );

    expect(rowsAt(dataset, "2026-08-31")).toMatchObject([
      {
        clienteId: "bought-on-cutoff",
        diasDesdeUltimaCompra: 0,
        regraMaisDe60Dias: 0,
        rotulo: 1,
      },
      {
        clienteId: "exactly-60",
        diasDesdeUltimaCompra: 60,
        regraMaisDe60Dias: 0,
        rotulo: 1,
      },
      {
        clienteId: "exactly-61",
        diasDesdeUltimaCompra: 61,
        regraMaisDe60Dias: 1,
        rotulo: 0,
      },
    ]);
  });

  it.each([
    { segmento: "Synthetic retail", limit: 90 },
    { segmento: " Cliente BLOQUEADA ", limit: 90 },
    { segmento: "  cOnStRuToRa  ", limit: 180 },
  ])(
    "selects the modeled population using the $limit-day limit for $segmento",
    ({ segmento, limit }) => {
      const cutoff = "2026-08-31";
      const dataset = buildChurnDataset(
        input(
          [
            title("before-limit", "order", addCalendarDays(cutoff, 1 - limit)),
            title("at-limit", "order", addCalendarDays(cutoff, -limit)),
          ],
          {
            coberturaFim: addCalendarDays(cutoff, limit),
            clientes: [
              customer("before-limit", { segmento }),
              customer("at-limit", { segmento }),
            ],
          },
        ),
      );

      expect(rowsAt(dataset, cutoff)).toMatchObject([
        { clienteId: "before-limit", diasDesdeUltimaCompra: limit - 1 },
      ]);
    },
  );

  it("labels a complete construction window at the inclusive 180-day deadline", () => {
    const cutoff = "2026-08-31";
    const deadline = addCalendarDays(cutoff, 180);
    const dataset = buildChurnDataset(
      input(
        [
          title("after-deadline", "last", cutoff),
          title("after-deadline", "return", addCalendarDays(deadline, 1)),
          title("on-deadline", "last", cutoff),
          title("on-deadline", "return", deadline),
        ],
        {
          coberturaFim: addCalendarDays(deadline, 1),
          clientes: [
            customer("after-deadline", { segmento: " Construtora " }),
            customer("on-deadline", { segmento: "CONSTRUTORA" }),
          ],
        },
      ),
    );

    expect(rowsAt(dataset, cutoff)).toMatchObject([
      { clienteId: "after-deadline", rotulo: 1 },
      { clienteId: "on-deadline", rotulo: 0 },
    ]);
  });

  it("drops construction rows without complete source coverage even if a repurchase is observed", () => {
    const cutoff = "2026-08-31";
    const coverageEnd = "2026-12-07";
    const dataset = buildChurnDataset(
      input(
        [
          title("observed", "last", cutoff),
          title("observed", "return", coverageEnd),
          title("unobserved", "last", cutoff),
          title("unobserved", "return", addCalendarDays(coverageEnd, 1)),
        ],
        {
          coberturaFim: coverageEnd,
          clientes: [
            customer("observed", { segmento: "Construtora" }),
            customer("unobserved", { segmento: "Construtora" }),
          ],
        },
      ),
    );

    expect(rowsAt(dataset, cutoff)).toEqual([]);
    expect(dataset.incompleteOutcomes).toEqual({
      training: 0,
      excluded: 0,
      validation: 2,
    });
  });

  it("uses June 29 as the last observed day for training outcomes", () => {
    const cutoff = "2026-03-31";
    const dataset = buildChurnDataset(
      input(
        [
          title("before-validation", "last", cutoff),
          title("before-validation", "return", "2026-06-29"),
          title("during-validation", "last", cutoff),
          title("during-validation", "return", "2026-06-30"),
        ],
        {
          coberturaFim: "2027-06-30",
          clientes: [
            customer("before-validation", { segmento: "Construtora" }),
            customer("during-validation", { segmento: "Construtora" }),
          ],
        },
      ),
    );

    expect(rowsAt(dataset, cutoff)).toMatchObject([
      { clienteId: "before-validation", rotulo: 0 },
    ]);
    expect(dataset.incompleteOutcomes).toEqual({
      training: 1,
      excluded: 0,
      validation: 0,
    });
  });

  it("gives construction companies 180 days and keeps them out of cutoffs without 180 observed days", () => {
    const titulos = [
      title("c", "last", "2026-04-01"),
      title("c", "returns-on-day-172", "2026-09-20"),
      title("d", "last", "2026-03-01"),
      title("e", "last", "2026-01-01"),
      title("r", "last", "2026-04-01"),
    ];
    const dataset = buildChurnDataset(
      input(titulos, {
        clientes: [
          customer("c", { segmento: "Construtora" }),
          customer("d", { segmento: "Construtora Civil" }),
          customer("e", { segmento: "Construtora" }),
          customer("r", { segmento: "Revenda" }),
        ],
      }),
    );

    expect(rowsAt(dataset, "2026-07-31")).toMatchObject([
      { clienteId: "c", diasDesdeUltimaCompra: 121, rotulo: 0 },
      { clienteId: "d", diasDesdeUltimaCompra: 152, rotulo: 1 },
    ]);
    expect(rowsAt(dataset, "2026-08-31")).toEqual([]);
  });

  it("uses earlier known purchases to reconcile the benchmark period", () => {
    const dataset = buildChurnDataset(
      input(
        [
          title("during-period", "last", "2024-11-01"),
          title("already-inactive", "last", "2024-05-01"),
        ],
        { coberturaInicio: "2024-04-01" },
      ),
    );
    expect(dataset.conferenciaPrd).toEqual({
      clientesNoPeriodo: 1,
      clientesEm30Setembro: 2,
    });
  });

  it("reconciles unique churned and still inactive customers from the same history", () => {
    const dataset = buildChurnDataset(
      input(
        [
          title("returned", "early", "2025-01-02"),
          title("returned", "recovery", "2026-09-15"),
          title("inactive", "last", "2026-07-02"),
          title("exactly-90", "older", "2026-07-02"),
          title("exactly-90", "next", "2026-09-30"),
        ],
        { coberturaInicio: "2025-01-02" },
      ),
    );

    expect(dataset.conferenciaPrd).toEqual({
      clientesNoPeriodo: 2,
      clientesEm30Setembro: 1,
    });
  });
});

describe("churn dataset CSV command", () => {
  it("registers the dataset operator command", async () => {
    const packageText = await readFile(
      new URL("../../../package.json", import.meta.url),
      "utf8",
    );
    const manifest = JSON.parse(packageText) as {
      scripts: Record<string, string>;
    };
    expect(manifest.scripts["data:churn-dataset"]).toBe(
      "node --import tsx scripts/data/run-churn-dataset.ts",
    );
  });

  it("writes a deterministic private CSV and prints aggregate counts", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "churn-dataset-"));
    try {
      const repoRoot = join(scratch, "repo");
      await mkdir(repoRoot);
      const out = join(repoRoot, "data", "churn-dataset");
      const source = input(
        [
          title("b", "late", "2026-08-31"),
          title("a", "early", "2026-08-31"),
          title("b", "continues", "2026-09-01"),
        ],
        {
          clientes: [
            {
              ...customer("a", { segmento: 'Retail, "Trade"' }),
              ...{ razaoSocial: "Private company", cnpj: "Private identifier" },
            },
            customer("b"),
          ],
        },
      );
      const stdout: string[] = [];
      const stderr: string[] = [];
      const options = {
        args: ["--", "--output", out],
        repoRoot,
        read: async () => Promise.resolve(source),
        print: (message: string) => stdout.push(message),
        printError: (message: string) => stderr.push(message),
      };
      expect(await runChurnDataset(options)).toBe(0);
      const file = join(out, "churn-dataset.csv");
      const first = await readFile(file, "utf8");
      expect(await runChurnDataset(options)).toBe(0);
      expect(await readFile(file, "utf8")).toBe(first);
      expect(first.split(/\r?\n/u)[0]).toContain("clienteId,dataCorte,");
      expect(first).toContain('"retail, ""trade"""');
      expect(first).not.toMatch(
        /razaoSocial|cnpj|Private company|Private identifier/u,
      );
      expect(first.indexOf("a,2026-08-31,")).toBeLessThan(
        first.indexOf("b,2026-08-31,"),
      );
      expect(stdout).toContain("2026-08-31: 2 rows, 1 positive");
      expect(stdout.join("\n")).not.toContain("retail");
      expect(stderr).toEqual([]);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });

  it("exports revenue variation with two decimal places and leaves it blank without prior revenue", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "churn-dataset-"));
    try {
      const out = join(scratch, "data", "churn-dataset");
      const source = input([
        title("decrease", "prior", "2026-05-31", { valorCentavos: 300 }),
        title("decrease", "current", "2026-08-31", { valorCentavos: 200 }),
        title("increase", "prior", "2026-05-31", { valorCentavos: 300 }),
        title("increase", "current", "2026-08-31", { valorCentavos: 400 }),
        title("no-baseline", "current", "2026-08-31"),
      ]);

      expect(
        await runChurnDataset({
          args: ["--output", out],
          repoRoot: scratch,
          read: () => Promise.resolve(source),
          print: () => undefined,
          printError: () => undefined,
        }),
      ).toBe(0);

      const csv = await readFile(join(out, "churn-dataset.csv"), "utf8");
      const [header, ...lines] = csv
        .trimEnd()
        .split(/\r?\n/u)
        .map((line) => line.split(","));
      const column = header?.indexOf("variacaoFaturamentoPct") ?? -1;
      expect(column).toBeGreaterThanOrEqual(0);
      expect(
        lines
          .filter((cells) => cells[1] === "2026-08-31")
          .map((cells) => [cells[0], cells[column]]),
      ).toEqual([
        ["decrease", "-33.33"],
        ["increase", "33.33"],
        ["no-baseline", ""],
      ]);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });

  it("reports a partial PRD comparison when observation starts after the reference period begins", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "churn-dataset-"));
    try {
      const source = input(
        [title("a", "first", "2025-07-01"), title("a", "latest", "2026-09-01")],
        { coberturaInicio: "2025-07-01" },
      );
      const stdout: string[] = [];
      const status = await runChurnDataset({
        args: ["--output", join(scratch, "data", "churn-dataset")],
        repoRoot: scratch,
        read: () => Promise.resolve(source),
        print: (message) => stdout.push(message),
        printError: () => undefined,
      });

      expect(status).toBe(0);
      expect(stdout).toContain(
        "PRD reconciliation uses partial history from 2025-07-01 (reference starts 2025-01-01).",
      );
      expect(stdout).toContain("PRD period: 1 observed, 34 expected.");
      expect(stdout).toContain("PRD 2026-09-30: 0 observed, 11 expected.");
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });

  it("rejects a blank output folder before reading the database", async () => {
    const errors: string[] = [];
    const read = vi.fn(() => Promise.resolve(input([])));
    expect(
      await runChurnDataset({
        args: ["--output", "   "],
        read,
        print: () => undefined,
        printError: (message) => errors.push(message),
      }),
    ).toBe(1);
    expect(read).not.toHaveBeenCalled();
    expect(errors).toEqual([
      'Usage: pnpm data:churn-dataset -- --output "<folder>"',
    ]);
  });

  it("rejects a directory redirected during the read before creating anything outside the allowed folder", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "churn-dataset-"));
    try {
      const repoRoot = join(scratch, "repo");
      const allowed = join(repoRoot, "data", "churn-dataset");
      const elsewhere = join(scratch, "redirected");
      await mkdir(allowed, { recursive: true });
      await mkdir(elsewhere);

      const result = await runChurnDataset({
        repoRoot,
        args: ["--output", join(allowed, "unexpected")],
        read: async () => {
          await rename(allowed, join(repoRoot, "moved"));
          await symlink(elsewhere, allowed, "junction");
          return input([title("buyer", "order", "2026-08-31")]);
        },
        print: () => undefined,
        printError: () => undefined,
      });
      expect(result).toBe(1);
      expect(existsSync(join(elsewhere, "unexpected"))).toBe(false);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });

  it("rejects unsafe output and preserves an earlier CSV when the data read fails", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "churn-dataset-"));
    try {
      const bad = join(scratch, "tracked");
      const out = join(scratch, "data", "churn-dataset");
      await mkdir(out, { recursive: true });
      const previous = join(out, "churn-dataset.csv");
      await writeFile(previous, "previous export", "utf8");
      const errors: string[] = [];
      const options = {
        repoRoot: scratch,
        read: () => Promise.reject(new Error("Private connection detail")),
        print: () => undefined,
        printError: (message: string) => errors.push(message),
      };

      expect(
        await runChurnDataset({ ...options, args: ["--output", bad] }),
      ).toBe(1);
      expect(existsSync(bad)).toBe(false);
      expect(
        await runChurnDataset({ ...options, args: ["--output", out] }),
      ).toBe(1);
      expect(await readFile(previous, "utf8")).toBe("previous export");
      expect(errors).toHaveLength(2);
      expect(errors.join("\n")).not.toContain("Private connection detail");
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });
});
