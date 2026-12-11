import { describe, expect, it } from "vitest";

import {
  substitutionListSchema,
  substitutionSalespeopleSchema,
  substitutionSchema,
} from "./substitutions.schemas.js";
import {
  SubstitutionNotFoundError,
  SubstitutionRuleError,
  SubstitutionsService,
} from "./substitutions.service.js";
import {
  alvaro,
  inactive,
  InMemorySubstitutionsRepository,
  juliana,
  manager,
  patricia,
  utc,
  withoutCode,
} from "./substitutions-test-doubles.js";

// 01:00 UTC of 11/12 is still 10/12 in Recife.
const at = new Date("2026-12-11T01:00:00Z");
const today = "2026-12-10";

function setup() {
  const repository = new InMemorySubstitutionsRepository();
  const service = new SubstitutionsService(repository, () => at);
  return { repository, service };
}

function body(inicio: string, fim: string) {
  return {
    vendedorId: patricia.id,
    substitutoId: juliana.id,
    inicio,
    fim,
  };
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(SubstitutionRuleError);
  return (error as SubstitutionRuleError).codigo;
}

describe("creating a substitution", () => {
  it("creates it under the lock of the covered salesperson", async () => {
    const { repository, service } = setup();

    const created = await service.create(
      manager.id,
      body("2026-12-14", "2026-12-18"),
    );

    expect(substitutionSchema.parse(created)).toMatchObject({
      vendedor: {
        id: patricia.id,
        nome: "Patrícia",
        codigoVendedor: "Patrícia ERP",
      },
      substituto: { id: juliana.id, nome: "Juliana" },
      inicio: "2026-12-14",
      fim: "2026-12-18",
      situacao: "AGENDADA",
      motivoSemEfeito: null,
    });
    expect(repository.locked).toEqual([patricia.id]);
  });

  it("accepts one day starting today in Recife, already in force", async () => {
    const { service } = setup();

    const created = await service.create(manager.id, body(today, today));

    expect(created.situacao).toBe("EM_VIGOR");
  });

  it.each([
    ["covered salesperson is unknown", { vendedorId: "unknown" }],
    ["covered salesperson is inactive", { vendedorId: inactive.id }],
    ["covered user is not a salesperson", { vendedorId: manager.id }],
    ["covered salesperson has no code", { vendedorId: withoutCode.id }],
    ["substitute is inactive", { substitutoId: inactive.id }],
    ["substitute is not a salesperson", { substitutoId: manager.id }],
    ["substitute has no code", { substitutoId: withoutCode.id }],
  ])("refuses when the %s", async (_case, change) => {
    const { repository, service } = setup();

    await expect(
      codeOf(service.create(manager.id, { ...body(today, today), ...change })),
    ).resolves.toBe("VENDEDOR_INVALIDO");
    expect(repository.rows).toHaveLength(0);
  });

  it("refuses the same salesperson on both sides", async () => {
    const { service } = setup();

    await expect(
      codeOf(
        service.create(manager.id, {
          ...body(today, today),
          substitutoId: patricia.id,
        }),
      ),
    ).resolves.toBe("MESMO_VENDEDOR");
  });

  it.each([
    ["ends before it starts", "2026-12-15", "2026-12-14"],
    ["starts before today", "2026-12-09", "2026-12-20"],
  ])("refuses a period that %s", async (_case, inicio, fim) => {
    const { service } = setup();

    await expect(
      codeOf(service.create(manager.id, body(inicio, fim))),
    ).resolves.toBe("PERIODO_INVALIDO");
  });

  it.each([
    ["the same period", "2026-12-14", "2026-12-18"],
    ["the last day", "2026-12-18", "2026-12-25"],
    ["the first day", "2026-12-11", "2026-12-14"],
    ["a day inside", "2026-12-15", "2026-12-15"],
    ["a period around it", "2026-12-11", "2026-12-31"],
  ])("refuses to overlap %s", async (_case, inicio, fim) => {
    const { repository, service } = setup();
    repository.add(patricia, alvaro, "2026-12-14", "2026-12-18");

    await expect(
      codeOf(service.create(manager.id, body(inicio, fim))),
    ).resolves.toBe("SUBSTITUICAO_SOBREPOSTA");
  });

  it("accepts the next day, an ended period, and other salespeople", async () => {
    const { repository, service } = setup();
    repository.add(patricia, alvaro, "2026-12-14", "2026-12-18");
    repository.add(patricia, alvaro, "2026-12-21", "2026-12-31", {
      encerradaEm: at,
    });
    repository.add(alvaro, juliana, "2026-12-14", "2026-12-31");

    await expect(
      service.create(manager.id, body("2026-12-19", "2026-12-31")),
    ).resolves.toMatchObject({ inicio: "2026-12-19" });
  });
});

describe("listing substitutions", () => {
  it("returns the ones in force and the future ones, by start and name", async () => {
    const { repository, service } = setup();
    repository.add(patricia, juliana, "2026-12-14", "2026-12-18");
    repository.add(juliana, alvaro, "2026-12-01", today);
    repository.add(alvaro, juliana, "2026-12-14", "2026-12-15");
    repository.add(patricia, alvaro, "2026-12-01", "2026-12-09");
    repository.add(alvaro, patricia, today, today, { encerradaEm: at });

    const list = await service.list();

    expect(
      substitutionListSchema
        .parse(list)
        .itens.map((item) => [
          item.vendedor.nome,
          item.situacao,
          item.motivoSemEfeito,
        ]),
    ).toEqual([
      ["Juliana", "EM_VIGOR", null],
      ["Álvaro", "AGENDADA", null],
      ["Patrícia", "AGENDADA", null],
    ]);
  });

  it("lists the active salespeople with a code, by name", async () => {
    const { service } = setup();

    const salespeople = await service.listSalespeople();

    expect(
      substitutionSalespeopleSchema.parse(salespeople).map(({ nome }) => nome),
    ).toEqual(["Álvaro", "Juliana", "Patrícia"]);
  });
});

describe("substitutions without effect", () => {
  it.each([
    ["VENDEDOR_INATIVO", { ...patricia, ativo: false }, juliana],
    ["VENDEDOR_SEM_CODIGO", { ...patricia, codigoVendedor: null }, juliana],
    [
      "VENDEDOR_NAO_E_VENDEDOR",
      { ...patricia, papel: "GERENTE" as const },
      juliana,
    ],
    ["SUBSTITUTO_INATIVO", patricia, { ...juliana, ativo: false }],
    [
      "SUBSTITUTO_NAO_E_VENDEDOR",
      patricia,
      { ...juliana, papel: "GERENTE" as const },
    ],
    [
      "VENDEDOR_INATIVO",
      { ...patricia, ativo: false },
      { ...juliana, ativo: false },
    ],
  ])(
    "lists one in force and one scheduled as %s",
    async (reason, vendedor, substituto) => {
      const { repository, service } = setup();
      repository.add(vendedor, substituto, today, today);
      repository.add(vendedor, substituto, "2026-12-14", "2026-12-18");

      const { itens } = substitutionListSchema.parse(await service.list());

      expect(
        itens.map((item) => [item.situacao, item.motivoSemEfeito]),
      ).toEqual([
        ["SEM_EFEITO", reason],
        ["SEM_EFEITO", reason],
      ]);
    },
  );

  it("keeps the status of the dates for a substitute without a code", async () => {
    const { repository, service } = setup();
    repository.add(patricia, withoutCode, today, today);

    const { itens } = await service.list();

    expect(itens[0]).toMatchObject({
      situacao: "EM_VIGOR",
      motivoSemEfeito: null,
    });
  });

  it("ends one and keeps the record", async () => {
    const { repository, service } = setup();
    const row = repository.add(patricia, inactive, today, today);

    await service.end(row.id);

    expect(repository.rows[0]?.encerradaEm).toEqual(at);
  });
});

describe("ending a substitution", () => {
  it.each([
    ["in force", "2026-12-01", today],
    ["scheduled", "2026-12-14", "2026-12-18"],
  ])("ends one %s and keeps the record", async (_case, inicio, fim) => {
    const { repository, service } = setup();
    const row = repository.add(patricia, juliana, inicio, fim);

    await service.end(row.id);

    expect(repository.rows[0]?.encerradaEm).toEqual(at);
  });

  it("answers not found for an unknown id", async () => {
    const { service } = setup();

    await expect(service.end(patricia.id)).rejects.toBeInstanceOf(
      SubstitutionNotFoundError,
    );
  });

  it.each([
    ["already ended", "2026-12-14", "2026-12-18", { encerradaEm: utc(today) }],
    ["finished yesterday", "2026-12-01", "2026-12-09", {}],
  ])("refuses one %s", async (_case, inicio, fim, overrides) => {
    const { repository, service } = setup();
    const row = repository.add(patricia, juliana, inicio, fim, overrides);

    await expect(codeOf(service.end(row.id))).resolves.toBe(
      "SUBSTITUICAO_ENCERRADA",
    );
  });

  it("refuses when another request ended it first", async () => {
    const { repository, service } = setup();
    const row = repository.add(patricia, juliana, today, today);
    repository.end = () => Promise.resolve(false);

    await expect(codeOf(service.end(row.id))).resolves.toBe(
      "SUBSTITUICAO_ENCERRADA",
    );
  });
});
