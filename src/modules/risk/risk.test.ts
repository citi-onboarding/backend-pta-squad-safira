import { describe, expect, it, vi } from "vitest";

import type { SessionUser } from "../../shared/http/require-role.js";
import {
  churnRiskListItemSchema,
  churnRiskListSchema,
} from "./risk.schemas.js";
import type {
  ChurnRiskItemCriteria,
  ChurnRiskListCriteria,
  ChurnRiskRecord,
  ContactInput,
  RiskForContact,
} from "./risk.service.js";
import { ChurnRiskService, PRAZO_CONTATO_DIAS_UTEIS } from "./risk.service.js";

// Wednesday 09/12/2026, noon in Recife.
const now = new Date("2026-12-09T15:00:00Z");
const latest = new Date("2026-12-07T09:00:00Z");
const previous = new Date("2026-11-30T09:00:00Z");

const gerente: SessionUser = {
  id: "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b5c",
  nome: "Fernanda Cavalcanti",
  papel: "GERENTE",
  ativo: true,
  codigoVendedor: null,
  codigosVendedor: [],
};
const financeiro: SessionUser = {
  ...gerente,
  nome: "Sérgio Barros",
  papel: "FINANCEIRO",
};
const patricia: SessionUser = {
  ...gerente,
  nome: "Patrícia",
  papel: "VENDEDOR",
  codigoVendedor: "Patrícia Lins",
  codigosVendedor: ["Patrícia Lins"],
};

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function record(
  n: number,
  overrides: Partial<ChurnRiskRecord> = {},
): ChurnRiskRecord {
  return {
    riscoId: uuid(100 + n),
    calculadoEm: latest,
    probabilidade: 0.5,
    faixa: "MEDIO",
    motivoPrincipal: "Sem compras recentes.",
    cliente: {
      id: uuid(n),
      codigoErp: `C${String(9000 + n)}`,
      razaoSocial: `Cliente ${String(n)} Ltda`,
      segmento: "Construtora",
    },
    codigoVendedor: "Patrícia Lins",
    ultimaCompraEm: null,
    faturamento12MesesCentavos: 0,
    contato: null,
    inicioSequenciaAltoEm: null,
    ...overrides,
  };
}

const contactBody = {
  resultado: "VAI_VOLTAR_A_COMPRAR",
  proximaAcao: "Ligar de novo na segunda para fechar o pedido da obra.",
} as const;

function riskForContact(
  overrides: Partial<RiskForContact> = {},
): RiskForContact {
  return {
    riscoId: uuid(101),
    clienteId: uuid(1),
    calculadoEm: latest,
    faixa: "ALTO",
    codigoVendedor: "Patrícia Lins",
    clienteAtivo: true,
    contatoRegistrado: false,
    ...overrides,
  };
}

// In-memory repository. The real one returns only the ATIVO clients of the
// given calculation in the ALTO and MEDIO bands, already joined with their
// receivables, contact, and ALTO run (covered by the integration tests).
interface ServiceOptions {
  latestCalculationAt?: Date | null;
  records?: ChurnRiskRecord[];
  salespersonNames?: Map<string, string>;
  contactRisk?: RiskForContact | null;
  /** Answers of successive reads of the risk, before falling back to contactRisk. */
  contactRisks?: RiskForContact[];
  contactWritten?: boolean;
  at?: Date;
}

function createService({
  latestCalculationAt = latest,
  records = [],
  salespersonNames = new Map([["Patrícia Lins", "Patrícia"]]),
  contactRisk = null,
  contactRisks = [],
  contactWritten = true,
  at = now,
}: ServiceOptions = {}) {
  const contactRisksInOrder = [...contactRisks];
  const repository = {
    latestCalculationAt: vi.fn(() => Promise.resolve(latestCalculationAt)),
    listLatest: vi.fn((criteria: ChurnRiskListCriteria) =>
      Promise.resolve(
        records.filter(
          (row) =>
            row.calculadoEm.getTime() === criteria.calculadoEm.getTime() &&
            (criteria.codigosVendedor === undefined ||
              criteria.codigosVendedor.includes(row.codigoVendedor)),
        ),
      ),
    ),
    findSalespersonNames: vi.fn((codes: string[]) =>
      Promise.resolve(
        new Map([...salespersonNames].filter(([code]) => codes.includes(code))),
      ),
    ),
    findRiskForContact: vi.fn((_riscoId: string) =>
      Promise.resolve(
        contactRisksInOrder.length > 0
          ? (contactRisksInOrder.shift() ?? null)
          : contactRisk,
      ),
    ),
    findListItem: vi.fn((criteria: ChurnRiskItemCriteria) =>
      Promise.resolve(
        records.find((row) => row.riscoId === criteria.riscoId) ?? null,
      ),
    ),
    recordContact: vi.fn(
      (
        _riscoId: string,
        _userId: string,
        _at: Date,
        _calculadoEm: Date,
        _contato: ContactInput,
      ) => Promise.resolve(contactWritten),
    ),
  };

  return {
    service: new ChurnRiskService(repository, () => at),
    repository,
  };
}

describe("ChurnRiskService.list", () => {
  it("returns an empty list when no risk was ever calculated", async () => {
    const { service, repository } = createService({
      latestCalculationAt: null,
    });

    const list = await service.list(gerente, {});

    expect(churnRiskListSchema.parse(list)).toEqual({
      calculadoEm: null,
      segmentos: [],
      vendedores: [],
      itens: [],
    });
    expect(repository.listLatest).not.toHaveBeenCalled();
  });

  it("reads the latest calculation with the 365-day revenue window ending today in Recife", async () => {
    // 01:30 UTC on 10/12 is still 09/12 in Recife.
    const { service, repository } = createService({
      at: new Date("2026-12-10T01:30:00Z"),
    });

    await service.list(gerente, {});

    expect(repository.listLatest).toHaveBeenCalledWith({
      calculadoEm: latest,
      faturamentoDesde: "2025-12-09",
      faturamentoAte: "2026-12-09",
    });
  });

  it("lists every portfolio for the sales manager and the finance role", async () => {
    const records = [
      record(1),
      record(2, { codigoVendedor: "Juliana Freitas" }),
    ];

    for (const user of [gerente, financeiro]) {
      const { service, repository } = createService({ records });

      const list = await service.list(user, {});

      expect(list.itens).toHaveLength(2);
      expect(repository.listLatest.mock.calls[0]?.[0]).not.toHaveProperty(
        "codigosVendedor",
      );
    }
  });

  it("lists only the salesperson's own portfolio", async () => {
    const { service, repository } = createService({
      records: [record(1), record(2, { codigoVendedor: "Juliana Freitas" })],
    });

    const list = await service.list(patricia, {});

    expect(repository.listLatest).toHaveBeenCalledWith(
      expect.objectContaining({ codigosVendedor: ["Patrícia Lins"] }),
    );
    expect(list.itens.map((item) => item.cliente.id)).toEqual([uuid(1)]);
  });

  it("refuses a salesperson who sends a salesperson filter", async () => {
    const { service, repository } = createService({ records: [record(1)] });

    await expect(
      service.list(patricia, { vendedor: "Patrícia Lins" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(repository.listLatest).not.toHaveBeenCalled();
  });

  it("accepts an empty salesperson filter from a salesperson", async () => {
    const { service } = createService({ records: [record(1)] });

    const list = await service.list(patricia, { vendedor: "" });

    expect(list.itens).toHaveLength(1);
  });

  it("refuses the administrator and a salesperson without a code", async () => {
    const { service } = createService({ records: [record(1)] });

    await expect(
      service.list({ ...gerente, papel: "ADMINISTRADOR" }, {}),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.list(
        { ...patricia, codigoVendedor: null, codigosVendedor: [] },
        {},
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("orders ALTO before MEDIO, then larger probability, then company name, then client id", async () => {
    const records = [
      record(1, { faixa: "MEDIO", probabilidade: 0.9 }),
      record(2, { faixa: "ALTO", probabilidade: 0.6 }),
      record(3, {
        faixa: "ALTO",
        probabilidade: 0.8,
        cliente: { ...record(3).cliente, razaoSocial: "Bela Vista Ltda" },
      }),
      // Accents sort with their letter in pt-BR: "Água" comes before "Bela".
      record(4, {
        faixa: "ALTO",
        probabilidade: 0.8,
        cliente: { ...record(4).cliente, razaoSocial: "Água Clara Ltda" },
      }),
      // Same band, probability, and name: the client id decides.
      record(6, {
        faixa: "MEDIO",
        probabilidade: 0.4,
        cliente: { ...record(6).cliente, razaoSocial: "Mesmo Nome Ltda" },
      }),
      record(5, {
        faixa: "MEDIO",
        probabilidade: 0.4,
        cliente: { ...record(5).cliente, razaoSocial: "Mesmo Nome Ltda" },
      }),
    ];
    const { service } = createService({ records });

    const list = await service.list(gerente, {});

    expect(list.itens.map((item) => item.cliente.id)).toEqual([
      uuid(4),
      uuid(3),
      uuid(2),
      uuid(1),
      uuid(5),
      uuid(6),
    ]);
  });

  it("filters by salesperson and segment with exact matches", async () => {
    const records = [
      record(1),
      record(2, { codigoVendedor: "Juliana Freitas" }),
      record(3, {
        cliente: { ...record(3).cliente, segmento: "Revenda" },
      }),
      record(4, {
        cliente: { ...record(4).cliente, segmento: "Construtora Civil" },
      }),
    ];
    const { service } = createService({ records });

    const list = await service.list(gerente, {
      vendedor: "Patrícia Lins",
      segmento: "Construtora",
    });

    expect(list.itens.map((item) => item.cliente.id)).toEqual([uuid(1)]);
  });

  it("treats empty filters as no filter", async () => {
    const { service } = createService({
      records: [record(1), record(2, { codigoVendedor: "Juliana Freitas" })],
    });

    const list = await service.list(gerente, { vendedor: "", segmento: "" });

    expect(list.itens).toHaveLength(2);
  });

  it("computes the filter choices before the filters, within the portfolio", async () => {
    const records = [
      record(1, { cliente: { ...record(1).cliente, segmento: "Revenda" } }),
      record(2, { codigoVendedor: "Juliana Freitas" }),
      record(3),
      record(4, { codigoVendedor: "Anderson Melo" }),
    ];
    const { service } = createService({
      records,
      salespersonNames: new Map([
        ["Patrícia Lins", "Patrícia"],
        ["Juliana Freitas", "Juliana"],
      ]),
    });

    const list = await service.list(gerente, {
      vendedor: "Juliana Freitas",
      segmento: "Construtora",
    });

    expect(list.itens.map((item) => item.cliente.id)).toEqual([uuid(2)]);
    expect(list.segmentos).toEqual(["Construtora", "Revenda"]);
    expect(list.vendedores).toEqual([
      { codigoVendedor: "Anderson Melo", nome: null },
      { codigoVendedor: "Juliana Freitas", nome: "Juliana" },
      { codigoVendedor: "Patrícia Lins", nome: "Patrícia" },
    ]);

    const own = await createService({ records }).service.list(patricia, {});
    expect(own.vendedores).toEqual([
      { codigoVendedor: "Patrícia Lins", nome: "Patrícia" },
    ]);
    expect(own.segmentos).toEqual(["Construtora", "Revenda"]);
  });

  it("publishes each item with its receivables, contact, and salesperson name", async () => {
    const { service } = createService({
      records: [
        record(1, {
          faixa: "MEDIO",
          motivoPrincipal: "Comprou 40% menos nos últimos 3 meses.",
          ultimaCompraEm: new Date("2026-09-23T00:00:00Z"),
          faturamento12MesesCentavos: 4_830_000,
          contato: {
            em: new Date("2026-12-08T13:30:00Z"),
            porNome: "Fernanda Cavalcanti",
            ...contactBody,
          },
        }),
        record(2, { codigoVendedor: "Sem Usuário" }),
      ],
    });

    const list = await service.list(gerente, {});

    expect(churnRiskListSchema.parse(list).calculadoEm).toBe(
      "2026-12-07T09:00:00.000Z",
    );
    expect(list.itens[0]).toEqual({
      riscoId: uuid(101),
      cliente: {
        id: uuid(1),
        codigoErp: "C9001",
        razaoSocial: "Cliente 1 Ltda",
        segmento: "Construtora",
      },
      codigoVendedor: "Patrícia Lins",
      vendedorNome: "Patrícia",
      faixa: "MEDIO",
      motivoPrincipal: "Comprou 40% menos nos últimos 3 meses.",
      calculadoEm: "2026-12-07T09:00:00.000Z",
      ultimaCompraEm: "2026-09-23",
      faturamento12MesesCentavos: 4_830_000,
      contato: {
        em: "2026-12-08T13:30:00.000Z",
        porNome: "Fernanda Cavalcanti",
        resultado: "VAI_VOLTAR_A_COMPRAR",
        proximaAcao: "Ligar de novo na segunda para fechar o pedido da obra.",
      },
      prazoContato: null,
      contatoAtrasado: false,
    });
    expect(list.itens[1]?.vendedorNome).toBeNull();
    expect(list.itens[1]?.ultimaCompraEm).toBeNull();
  });
});

describe("ChurnRiskService.list contact deadline (question 20)", () => {
  function alto(overrides: Partial<ChurnRiskRecord> = {}) {
    return record(1, {
      faixa: "ALTO",
      motivoPrincipal: "Está há 75 dias sem comprar.",
      ...overrides,
    });
  }

  async function itemAt(at: Date, overrides: Partial<ChurnRiskRecord>) {
    const { service } = createService({ records: [alto(overrides)], at });
    const list = await service.list(gerente, {});
    return list.itens[0];
  }

  // Question 20 (Sérgio, 2026-12-08): try the contact within two business days.
  it("uses 2 business days", () => {
    expect(PRAZO_CONTATO_DIAS_UTEIS).toBe(2);
  });

  it("counts from the first calculation of the run, so it does not restart every week", async () => {
    // ALTO on 23/11, 30/11, and 07/12: the run started on Monday 23/11.
    const item = await itemAt(now, {
      inicioSequenciaAltoEm: new Date("2026-11-23T09:00:00Z"),
    });

    expect(item?.prazoContato).toBe("2026-11-25");
    expect(item?.contatoAtrasado).toBe(true);
  });

  it("counts from the calculation date in Recife", async () => {
    // 02:00 UTC on Monday 07/12 is Sunday 06/12 in Recife.
    const item = await itemAt(now, {
      inicioSequenciaAltoEm: new Date("2026-12-07T02:00:00Z"),
    });

    expect(item?.prazoContato).toBe("2026-12-08");
  });

  it("is not late on the deadline day and is late on the next business day", async () => {
    const run = { inicioSequenciaAltoEm: latest };

    const onDeadline = await itemAt(new Date("2026-12-09T20:00:00Z"), run);
    const nextDay = await itemAt(new Date("2026-12-10T12:00:00Z"), run);

    expect(onDeadline?.prazoContato).toBe("2026-12-09");
    expect(onDeadline?.contatoAtrasado).toBe(false);
    expect(nextDay?.contatoAtrasado).toBe(true);
  });

  it("is not late when a contact was recorded on or after the start of the run", async () => {
    const item = await itemAt(new Date("2026-12-15T12:00:00Z"), {
      inicioSequenciaAltoEm: previous,
      contato: { em: previous, porNome: "Fernanda Cavalcanti", ...contactBody },
    });

    expect(item?.contatoAtrasado).toBe(false);
  });

  it("is late when the only contact is from before the run, and still shows it", async () => {
    // Recorded before question 20 was answered: no outcome or next action.
    const contato = {
      em: new Date("2026-10-05T14:00:00Z"),
      porNome: "Fernanda Cavalcanti",
      resultado: null,
      proximaAcao: null,
    };
    const item = await itemAt(new Date("2026-12-15T12:00:00Z"), {
      inicioSequenciaAltoEm: previous,
      contato,
    });

    expect(item?.contatoAtrasado).toBe(true);
    expect(item?.contato).toEqual({
      em: "2026-10-05T14:00:00.000Z",
      porNome: "Fernanda Cavalcanti",
      resultado: null,
      proximaAcao: null,
    });
  });

  it("has no deadline in the medium band", async () => {
    const item = await itemAt(new Date("2027-01-15T12:00:00Z"), {
      faixa: "MEDIO",
      inicioSequenciaAltoEm: null,
    });

    expect(item?.prazoContato).toBeNull();
    expect(item?.contatoAtrasado).toBe(false);
  });
});

describe("ChurnRiskService.recordContact", () => {
  it("records the contact with the session user and the server time, and returns the updated item", async () => {
    const contato = { em: now, porNome: "Fernanda Cavalcanti", ...contactBody };
    const { service, repository } = createService({
      contactRisk: riskForContact(),
      records: [
        record(1, {
          faixa: "ALTO",
          inicioSequenciaAltoEm: latest,
          contato,
        }),
      ],
    });

    const item = await service.recordContact(gerente, uuid(101), contactBody);

    // The write itself checks that the risk is still a list item.
    expect(repository.recordContact).toHaveBeenCalledWith(
      uuid(101),
      gerente.id,
      now,
      latest,
      contactBody,
    );
    // The answer is read by the risk id, so it describes the written row.
    expect(repository.findListItem).toHaveBeenCalledWith({
      riscoId: uuid(101),
      faturamentoDesde: "2025-12-09",
      faturamentoAte: "2026-12-09",
    });
    expect(churnRiskListItemSchema.parse(item)).toMatchObject({
      riscoId: uuid(101),
      contato: {
        em: "2026-12-09T15:00:00.000Z",
        porNome: "Fernanda Cavalcanti",
        ...contactBody,
      },
      prazoContato: "2026-12-09",
      contatoAtrasado: false,
    });
  });

  it("lets the salesperson record the contact of a client of their portfolio", async () => {
    const { service, repository } = createService({
      contactRisk: riskForContact(),
      records: [record(1, { faixa: "ALTO", inicioSequenciaAltoEm: latest })],
    });

    await service.recordContact(patricia, uuid(101), contactBody);

    expect(repository.recordContact).toHaveBeenCalledWith(
      uuid(101),
      patricia.id,
      now,
      latest,
      contactBody,
    );
  });

  it("answers 404 to a salesperson for a client of another portfolio", async () => {
    const { service, repository } = createService({
      contactRisk: riskForContact({ codigoVendedor: "Ricardo Souza" }),
    });

    await expect(
      service.recordContact(patricia, uuid(101), contactBody),
    ).rejects.toMatchObject({ status: 404 });
    expect(repository.recordContact).not.toHaveBeenCalled();
  });

  it("answers 403 to a salesperson without a salesperson code", async () => {
    const { service, repository } = createService({
      contactRisk: riskForContact(),
    });

    await expect(
      service.recordContact(
        { ...patricia, codigoVendedor: null, codigosVendedor: [] },
        uuid(101),
        contactBody,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(repository.recordContact).not.toHaveBeenCalled();
  });

  it("answers RISCO_DESATUALIZADO when the write records nothing because the client left the list meanwhile", async () => {
    const { service, repository } = createService({
      contactRisks: [riskForContact(), riskForContact({ clienteAtivo: false })],
      contactWritten: false,
    });

    await expect(
      service.recordContact(gerente, uuid(101), contactBody),
    ).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "RISCO_DESATUALIZADO" },
    });
    expect(repository.findRiskForContact).toHaveBeenCalledTimes(2);
    expect(repository.findListItem).not.toHaveBeenCalled();
  });

  it("answers RISCO_DESATUALIZADO when a new calculation arrives between the read and the write", async () => {
    const newer = new Date("2026-12-14T09:00:00Z");
    const { service, repository } = createService({
      contactRisks: [riskForContact(), riskForContact()],
      contactWritten: false,
    });
    repository.latestCalculationAt
      .mockResolvedValueOnce(latest)
      .mockResolvedValueOnce(newer);

    await expect(
      service.recordContact(gerente, uuid(101), contactBody),
    ).rejects.toMatchObject({ extensions: { codigo: "RISCO_DESATUALIZADO" } });
  });

  it("answers 404 when the risk does not exist", async () => {
    const { service, repository } = createService({ contactRisk: null });

    await expect(
      service.recordContact(gerente, uuid(999), contactBody),
    ).rejects.toMatchObject({ status: 404 });
    expect(repository.recordContact).not.toHaveBeenCalled();
  });

  it.each([
    ["it is outside the latest calculation", { calculadoEm: previous }],
    ["it is in the BAIXO band", { faixa: "BAIXO" as const }],
    ["the client is no longer ATIVO", { clienteAtivo: false }],
  ])(
    "answers 409 RISCO_DESATUALIZADO when %s",
    async (_case, overrides: Partial<RiskForContact>) => {
      const { service, repository } = createService({
        contactRisk: riskForContact(overrides),
      });

      await expect(
        service.recordContact(gerente, uuid(101), contactBody),
      ).rejects.toMatchObject({
        status: 409,
        type: "https://distrilux.dev/problems/churn-risk-contact",
        extensions: { codigo: "RISCO_DESATUALIZADO" },
      });
      expect(repository.recordContact).not.toHaveBeenCalled();
    },
  );

  it("answers RISCO_DESATUALIZADO before CONTATO_JA_REGISTRADO for an old risk with a contact", async () => {
    const { service } = createService({
      contactRisk: riskForContact({
        calculadoEm: previous,
        contatoRegistrado: true,
      }),
    });

    await expect(
      service.recordContact(gerente, uuid(101), contactBody),
    ).rejects.toMatchObject({ extensions: { codigo: "RISCO_DESATUALIZADO" } });
  });

  it("answers 409 CONTATO_JA_REGISTRADO and keeps the first contact", async () => {
    const { service, repository } = createService({
      contactRisk: riskForContact({ contatoRegistrado: true }),
    });

    await expect(
      service.recordContact(gerente, uuid(101), contactBody),
    ).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "CONTATO_JA_REGISTRADO" },
    });
    expect(repository.recordContact).not.toHaveBeenCalled();
  });

  it("answers CONTATO_JA_REGISTRADO when another click recorded the contact first", async () => {
    const { service } = createService({
      contactRisks: [
        riskForContact(),
        riskForContact({ contatoRegistrado: true }),
      ],
      contactWritten: false,
    });

    await expect(
      service.recordContact(gerente, uuid(101), contactBody),
    ).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "CONTATO_JA_REGISTRADO" },
    });
  });
});

describe("churn risks of a covered portfolio", () => {
  const substitute: SessionUser = {
    ...patricia,
    codigoVendedor: "Juliana Freitas",
    codigosVendedor: ["Juliana Freitas", "Patrícia Lins"],
  };

  it("lists the own and the covered clients only", async () => {
    const { service } = createService({
      records: [
        record(1),
        record(2, { codigoVendedor: "Juliana Freitas" }),
        record(3, { codigoVendedor: "Ricardo Souza" }),
      ],
    });

    const list = await service.list(substitute, {});

    expect(list.itens.map((item) => item.cliente.id).sort()).toEqual([
      uuid(1),
      uuid(2),
    ]);
  });

  it("records the contact of a covered client", async () => {
    const { service, repository } = createService({
      contactRisk: riskForContact(),
      records: [record(1, { faixa: "ALTO", inicioSequenciaAltoEm: latest })],
    });

    await service.recordContact(substitute, uuid(101), contactBody);

    expect(repository.recordContact).toHaveBeenCalled();
  });

  it("answers 404 for a client outside both portfolios", async () => {
    const { service } = createService({
      contactRisk: riskForContact({ codigoVendedor: "Ricardo Souza" }),
    });

    await expect(
      service.recordContact(substitute, uuid(101), contactBody),
    ).rejects.toMatchObject({ status: 404 });
  });
});
