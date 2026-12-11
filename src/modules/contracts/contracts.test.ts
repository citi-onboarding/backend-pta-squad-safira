import { randomUUID } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { ContractCreateError } from "./contracts.errors.js";
import { contractListSchema } from "./contracts.schemas.js";
import { ContractsService, getNoticeStatus } from "./contracts.service.js";
import type {
  ContractRecord,
  ContractsRepository,
} from "./contracts.service.js";

const today = "2026-12-05";
const now = new Date(`${today}T14:00:00Z`);
const firstClient = {
  id: "20000000-0000-4000-8000-000000000001",
  codigoErp: "C9001",
  razaoSocial: "Construtora Exemplo Ltda",
};
const secondClient = {
  id: "20000000-0000-4000-8000-000000000002",
  codigoErp: "C9002",
  razaoSocial: "Revenda Exemplo ME",
};

function contract(overrides: Partial<ContractRecord> = {}): ContractRecord {
  return {
    id: randomUUID(),
    numero: "CT-EX-01",
    cliente: firstClient,
    inicio: "2026-10-01",
    fim: "2027-01-14",
    avisoPrevioDias: 30,
    antecedenciaAvisoDias: 30,
    renovacaoAutomatica: false,
    temAditivo: false,
    dataLimiteAviso: "2026-12-15",
    avisoTratadoEm: null,
    avisoTratadoPorNome: null,
    prazoPagamentoDias: null,
    volumeMinimoCentavos: null,
    arquivo: "CT-EX-01.pdf",
    documentoId: null,
    criadoEm: new Date("2026-10-01T15:00:00Z"),
    ...overrides,
  };
}

function serviceWith(records: ContractRecord[] = [], clock = () => now) {
  const repository = {
    list: vi.fn<ContractsRepository["list"]>().mockResolvedValue(records),
    findById: vi
      .fn<ContractsRepository["findById"]>()
      .mockImplementation((id) =>
        Promise.resolve(records.find((record) => record.id === id) ?? null),
      ),
    create: vi.fn<ContractsRepository["create"]>(),
    markNoticeHandled: vi.fn<ContractsRepository["markNoticeHandled"]>(),
  } satisfies ContractsRepository;
  return new ContractsService(repository, clock);
}

describe("getNoticeStatus", () => {
  it.each([
    ["deadline in 60 days", "2027-03-05", "2027-02-03", "EM_DIA", 60],
    ["deadline in 10 days", "2027-01-14", "2026-12-15", "AVISAR", 10],
    [
      "deadline passed during the term",
      "2026-12-30",
      "2026-11-30",
      "PRAZO_DE_AVISO_VENCIDO",
      -5,
    ],
    [
      "term expiration takes precedence",
      "2026-11-25",
      "2026-10-26",
      "VENCIDO",
      -40,
    ],
    ["deadline in exactly 30 days", "2027-02-03", "2027-01-04", "AVISAR", 30],
    ["deadline in exactly 31 days", "2027-02-04", "2027-01-05", "EM_DIA", 31],
    [
      "last day of the term",
      "2026-12-05",
      "2026-11-05",
      "PRAZO_DE_AVISO_VENCIDO",
      -30,
    ],
    ["day after the term", "2026-12-04", "2026-11-04", "VENCIDO", -31],
    [
      "triage spike deadline",
      "2026-12-24",
      "2026-11-24",
      "PRAZO_DE_AVISO_VENCIDO",
      -11,
    ],
  ])(
    "calculates status and signed days for %s",
    (_name, fim, dataLimiteAviso, situacao, diasAteDataLimite) => {
      expect(
        getNoticeStatus(
          { fim, dataLimiteAviso, antecedenciaAvisoDias: 30 },
          today,
        ),
      ).toEqual({
        situacao,
        diasAteDataLimite,
      });
    },
  );

  // Question 19: the sales team may give a contract a longer lead time.
  it.each([
    [30, "EM_DIA"],
    [45, "AVISAR"],
    [60, "AVISAR"],
  ])(
    "uses the contract's lead time of %i days for a deadline in 45 days",
    (antecedenciaAvisoDias, situacao) => {
      expect(
        getNoticeStatus(
          {
            fim: "2027-02-18",
            dataLimiteAviso: "2027-01-19",
            antecedenciaAvisoDias,
          },
          today,
        ),
      ).toEqual({ situacao, diasAteDataLimite: 45 });
    },
  );
});

describe("ContractsService notice status", () => {
  it("uses the Recife date when UTC is already on the next day", async () => {
    const record = contract({
      fim: "2027-01-03",
      dataLimiteAviso: "2026-12-04",
    });
    const service = serviceWith(
      [record],
      () => new Date("2026-12-05T02:30:00Z"),
    );

    await expect(service.getById(record.id)).resolves.toMatchObject({
      situacao: "AVISAR",
      diasAteDataLimite: 0,
    });
  });

  it("recalculates an unchanged contract on the deadline and the following day", async () => {
    const record = contract({ fim: "2027-01-04", dataLimiteAviso: today });
    let readingTime = now;
    const service = serviceWith([record], () => readingTime);

    await expect(service.getById(record.id)).resolves.toMatchObject({
      situacao: "AVISAR",
      diasAteDataLimite: 0,
    });
    readingTime = new Date("2026-12-06T14:00:00Z");
    await expect(service.getById(record.id)).resolves.toMatchObject({
      situacao: "PRAZO_DE_AVISO_VENCIDO",
      diasAteDataLimite: -1,
    });
  });

  it("shows a notice window that opens before the term starts", async () => {
    const record = contract({ inicio: "2026-12-25" });

    await expect(
      serviceWith([record]).getById(record.id),
    ).resolves.toMatchObject({
      situacao: "AVISAR",
      diasAteDataLimite: 10,
    });
  });

  it("derives the same status and day count with or without automatic renewal", async () => {
    const manual = contract();
    const automatic = contract({
      numero: "CT-EX-02",
      renovacaoAutomatica: true,
    });
    const service = serviceWith([manual, automatic]);

    const { contratos } = await service.list({});

    expect(contratos).toMatchObject([
      {
        id: manual.id,
        renovacaoAutomatica: false,
        situacao: "AVISAR",
        diasAteDataLimite: 10,
      },
      {
        id: automatic.id,
        renovacaoAutomatica: true,
        situacao: "AVISAR",
        diasAteDataLimite: 10,
      },
    ]);
  });
});

describe("ContractsService list", () => {
  function recordsByStatus() {
    return [
      contract({
        numero: "CT-EX-01",
        cliente: secondClient,
        fim: "2027-03-05",
        dataLimiteAviso: "2027-02-03",
      }),
      contract({ numero: "CT-EX-02", cliente: secondClient }),
      contract({
        numero: "CT-EX-03",
        cliente: secondClient,
        fim: "2026-12-30",
        dataLimiteAviso: "2026-11-30",
      }),
      contract({
        numero: "CT-EX-04",
        fim: "2026-11-25",
        dataLimiteAviso: "2026-10-26",
      }),
    ];
  }

  const summary = { emDia: 1, avisar: 1, prazoDeAvisoVencido: 1, vencido: 1 };

  it("returns all 26 rows with the list fields and without pagination", async () => {
    const records = Array.from({ length: 26 }, (_, index) =>
      contract({
        numero: `CT-EX-${String(index + 1).padStart(2, "0")}`,
        temAditivo: index % 2 === 1,
        avisoTratadoEm: new Date("2026-12-01T14:00:00Z"),
        avisoTratadoPorNome: "Fernanda Cavalcanti",
      }),
    );

    const result = contractListSchema.parse(
      await serviceWith(records).list({}),
    );

    expect(result.contratos.map(({ id }) => id)).toEqual(
      records.map(({ id }) => id),
    );
    expect(result.contratos.map(({ temAditivo }) => temAditivo)).toEqual(
      records.map(({ temAditivo }) => temAditivo),
    );
    expect(result.contratos[0]).toEqual({
      id: records[0]?.id,
      numero: "CT-EX-01",
      cliente: firstClient,
      inicio: "2026-10-01",
      fim: "2027-01-14",
      avisoPrevioDias: 30,
      antecedenciaAvisoDias: 30,
      renovacaoAutomatica: false,
      temAditivo: false,
      dataLimiteAviso: "2026-12-15",
      situacao: "AVISAR",
      diasAteDataLimite: 10,
      // E03: who handled the notice and when, as stored.
      avisoTratadoEm: "2026-12-01T14:00:00.000Z",
      avisoTratadoPorNome: "Fernanda Cavalcanti",
    });
    expect(result.resumo).toEqual({
      emDia: 0,
      avisar: 26,
      prazoDeAvisoVencido: 0,
      vencido: 0,
    });
  });

  it("sorts by deadline first and contract number on ties", async () => {
    const records = [
      contract({ fim: "2027-03-05", dataLimiteAviso: "2027-02-03" }),
      contract({ numero: "CT-EX-03" }),
      contract({ numero: "CT-EX-02" }),
    ];

    const { contratos } = await serviceWith(records).list({});

    expect(contratos.map(({ numero }) => numero)).toEqual([
      "CT-EX-02",
      "CT-EX-03",
      "CT-EX-01",
    ]);
  });

  it.each([
    {
      scenario: "status",
      query: { situacao: "AVISAR" },
      numbers: ["CT-EX-02"],
    },
    {
      scenario: "client",
      query: { clienteId: firstClient.id },
      numbers: ["CT-EX-04"],
    },
    {
      scenario: "both filters",
      query: { situacao: "AVISAR", clienteId: secondClient.id },
      numbers: ["CT-EX-02"],
    },
    {
      scenario: "a client without contracts",
      query: { clienteId: "20000000-0000-4000-8000-000000000003" },
      numbers: [],
    },
  ] as const)(
    "filters by $scenario and keeps the unfiltered summary",
    async ({ query, numbers }) => {
      const { contratos, resumo } =
        await serviceWith(recordsByStatus()).list(query);

      expect(contratos.map(({ numero }) => numero)).toEqual(numbers);
      expect(resumo).toEqual(summary);
    },
  );

  it("applies both filters when only the client matches", async () => {
    const { contratos, resumo } = await serviceWith(recordsByStatus()).list({
      clienteId: firstClient.id,
      situacao: "EM_DIA",
    });

    expect(contratos).toEqual([]);
    expect(resumo).toEqual(summary);
  });

  it("returns an empty list and zero counts for an empty registry", async () => {
    await expect(serviceWith().list({})).resolves.toEqual({
      contratos: [],
      resumo: { emDia: 0, avisar: 0, prazoDeAvisoVencido: 0, vencido: 0 },
    });
  });
});

// IA-04: saving from the triage confirms the document as the signed-in manager.
describe("ContractsService create", () => {
  const managerId = "30000000-0000-4000-8000-000000000001";
  const documentoId = "40000000-0000-4000-8000-000000000001";
  const input = {
    numero: "CT-EX-01",
    clienteId: firstClient.id,
    inicio: "2026-10-01",
    fim: "2027-01-14",
    avisoPrevioDias: 30,
    antecedenciaAvisoDias: 30,
    renovacaoAutomatica: false,
    temAditivo: false,
    arquivo: "CT-EX-01.pdf",
    documentoId,
  };

  function createWith(create: ContractsRepository["create"]) {
    const repository = {
      list: vi.fn<ContractsRepository["list"]>(),
      findById: vi.fn<ContractsRepository["findById"]>(),
      create: vi.fn(create),
      markNoticeHandled: vi.fn<ContractsRepository["markNoticeHandled"]>(),
    } satisfies ContractsRepository;
    return { repository, service: new ContractsService(repository, () => now) };
  }

  it("passes the deadline, the confirming manager, and the service clock's time to the repository", async () => {
    const { repository, service } = createWith(() =>
      Promise.resolve(contract({ documentoId })),
    );

    await service.create(input, managerId);

    expect(repository.create).toHaveBeenCalledWith({
      ...input,
      dataLimiteAviso: "2026-12-15",
      confirmadoPorId: managerId,
      confirmadoEm: now,
    });
  });

  it.each([
    ["DOCUMENTO_JA_CONFIRMADO", 409],
    ["DOCUMENTO_INVALIDO", 422],
  ] as const)("answers %s with %d and its code", async (codigo, status) => {
    const { service } = createWith(() =>
      Promise.reject(new ContractCreateError(codigo)),
    );

    await expect(service.create(input, managerId)).rejects.toMatchObject({
      status,
      extensions: { codigo },
    });
  });
});

// E03: a manager marks a contract notice as handled, once.
describe("ContractsService markNoticeHandled", () => {
  const managerId = "30000000-0000-4000-8000-000000000001";
  const handledAt = new Date("2026-12-01T14:00:00Z");

  function handleWith(record: ContractRecord | null) {
    const repository = {
      list: vi.fn<ContractsRepository["list"]>(),
      findById: vi
        .fn<ContractsRepository["findById"]>()
        .mockResolvedValue(record),
      create: vi.fn<ContractsRepository["create"]>(),
      markNoticeHandled: vi
        .fn<ContractsRepository["markNoticeHandled"]>()
        .mockImplementation((_id, handled) =>
          Promise.resolve(
            record && {
              ...record,
              avisoTratadoEm: handled.avisoTratadoEm,
              avisoTratadoPorNome: "Fernanda Cavalcanti",
            },
          ),
        ),
    } satisfies ContractsRepository;
    return { repository, service: new ContractsService(repository, () => now) };
  }

  it("stores the manager and the service clock's time for an AVISAR notice", async () => {
    const record = contract();
    const { repository, service } = handleWith(record);

    const detail = await service.markNoticeHandled(record.id, managerId);

    expect(repository.markNoticeHandled).toHaveBeenCalledWith(record.id, {
      avisoTratadoPorId: managerId,
      avisoTratadoEm: now,
    });
    expect(detail).toMatchObject({
      id: record.id,
      situacao: "AVISAR",
      diasAteDataLimite: 10,
      avisoTratadoEm: now.toISOString(),
      avisoTratadoPorNome: "Fernanda Cavalcanti",
    });
  });

  it("handles a notice whose deadline already passed", async () => {
    const record = contract({
      fim: "2026-12-30",
      dataLimiteAviso: "2026-11-30",
    });
    const { service } = handleWith(record);

    await expect(
      service.markNoticeHandled(record.id, managerId),
    ).resolves.toMatchObject({ situacao: "PRAZO_DE_AVISO_VENCIDO" });
  });

  it.each([
    ["EM_DIA", "2027-03-05", "2027-02-03"],
    ["VENCIDO", "2026-11-25", "2026-10-26"],
  ])(
    "answers %s with 409 CONTRATO_SEM_AVISO and stores nothing",
    async (_situacao, fim, dataLimiteAviso) => {
      const record = contract({ fim, dataLimiteAviso });
      const { repository, service } = handleWith(record);

      await expect(
        service.markNoticeHandled(record.id, managerId),
      ).rejects.toMatchObject({
        status: 409,
        extensions: { codigo: "CONTRATO_SEM_AVISO" },
      });
      expect(repository.markNoticeHandled).not.toHaveBeenCalled();
    },
  );

  it("answers a handled notice with 409 AVISO_JA_TRATADO, even after the term ended", async () => {
    const record = contract({
      fim: "2026-11-25",
      dataLimiteAviso: "2026-10-26",
      avisoTratadoEm: handledAt,
      avisoTratadoPorNome: "Fernanda Cavalcanti",
    });
    const { repository, service } = handleWith(record);

    await expect(
      service.markNoticeHandled(record.id, managerId),
    ).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "AVISO_JA_TRATADO" },
    });
    expect(repository.markNoticeHandled).not.toHaveBeenCalled();
  });

  it("answers 409 AVISO_JA_TRATADO when another request handled it first", async () => {
    const record = contract();
    const { repository, service } = handleWith(record);
    repository.markNoticeHandled.mockResolvedValue(null);

    await expect(
      service.markNoticeHandled(record.id, managerId),
    ).rejects.toMatchObject({
      status: 409,
      extensions: { codigo: "AVISO_JA_TRATADO" },
    });
  });

  it("answers 404 for an unknown contract", async () => {
    const { repository, service } = handleWith(null);

    await expect(
      service.markNoticeHandled(randomUUID(), managerId),
    ).rejects.toMatchObject({ status: 404 });
    expect(repository.markNoticeHandled).not.toHaveBeenCalled();
  });
});
