import { describe, expect, it, vi } from "vitest";

import type { Database } from "../../shared/database/create-database.js";
import { Prisma } from "../../shared/database/generated/client.js";
import { PrismaTriageRepository } from "./triage.repository.js";
import type { NewTriage } from "./triage.service.js";

const triage: NewTriage = {
  id: "10000000-0000-4000-8000-000000000001",
  arquivo: "synthetic.pdf",
  enviadoPorId: "20000000-0000-4000-8000-000000000001",
  enviadoEm: new Date("2026-12-07T12:00:00Z"),
  tipo: "OUTRO",
  situacao: "ERRO",
  clienteId: null,
  execucao: {
    passos: [
      { acao: "DOCUMENT_READ_FAILED", detalhe: "The PDF could not be read." },
    ],
    ferramentasChamadas: [],
    resultado: {
      tipo: null,
      motivo: null,
      identificacao: "NAO_IDENTIFICADO",
      cnpjNoDocumento: null,
      nomeNoDocumento: null,
      candidatos: [],
      observacoes: [],
      alertas: [],
    },
    erro: "INVALID_PDF",
    duracaoMs: 7,
    modelo: "claude-haiku-5-5",
    tentativas: 2,
    tokensEntrada: 82_000,
    tokensSaida: 3_000,
    custoEstimadoMicrodolares: 5_250,
  },
};

describe("Prisma triage repository", () => {
  it("creates the document and its execution in one nested database write", async () => {
    const create = vi.fn().mockResolvedValue({
      ...triage,
      cliente: null,
      execucoes: [triage.execucao],
    });
    const repository = new PrismaTriageRepository({
      documento: { create },
    } as unknown as Database);

    const result = await repository.record(triage);

    expect(create).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          id: triage.id,
          arquivo: triage.arquivo,
          enviadoPorId: triage.enviadoPorId,
          tipo: "OUTRO",
          situacao: "ERRO",
          execucoes: {
            create: expect.objectContaining({
              passos: triage.execucao.passos,
              ferramentasChamadas: [],
              resultado: triage.execucao.resultado,
              erro: "INVALID_PDF",
              duracaoMs: 7,
              modelo: "claude-haiku-5-5",
              tentativas: 2,
              tokensEntrada: 82_000,
              tokensSaida: 3_000,
              custoEstimadoMicrodolares: 5_250,
            }),
          },
        }),
      }),
    );
    expect(result.execucao).toMatchObject({
      erro: "INVALID_PDF",
      resultado: { tipo: null, motivo: null },
      modelo: "claude-haiku-5-5",
      tentativas: 2,
      custoEstimadoMicrodolares: 5_250,
    });
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      select: {
        execucoes: {
          select: {
            modelo: true,
            tentativas: true,
            tokensEntrada: true,
            tokensSaida: true,
            custoEstimadoMicrodolares: true,
          },
        },
      },
    });
  });

  it("reads an execution recorded before IA-05", async () => {
    const legacyExecution = {
      ...triage.execucao,
      ferramentasChamadas: [
        { nome: "buscar_cliente_por_cnpj", totalResultados: 0 },
      ],
      modelo: null,
      tentativas: null,
      tokensEntrada: null,
      tokensSaida: null,
      custoEstimadoMicrodolares: null,
    };
    const findUnique = vi.fn().mockResolvedValue({
      ...triage,
      cliente: null,
      execucoes: [
        { id: "30000000-0000-4000-8000-000000000001", ...legacyExecution },
      ],
    });
    const repository = new PrismaTriageRepository({
      documento: { findUnique },
    } as unknown as Database);

    await expect(repository.findById(triage.id)).resolves.toMatchObject({
      execucao: legacyExecution,
    });
  });

  it("uses an exact CNPJ and requests only the fields needed for triage", async () => {
    const findUnique = vi.fn().mockResolvedValue(null);
    const repository = new PrismaTriageRepository({
      cliente: { findUnique },
    } as unknown as Database);

    await expect(repository.findByCnpj("00000000000100")).resolves.toBeNull();

    expect(findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { cnpj: "00000000000100" },
      select: {
        id: true,
        codigoErp: true,
        razaoSocial: true,
        cnpj: true,
        cidade: true,
        uf: true,
        status: true,
        codigoVendedor: true,
      },
    });
  });

  it("distinguishes a foreign-key rejection from a connection failure", async () => {
    const connectionFailure = new Error("synthetic connection failure");
    const create = vi
      .fn()
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError(
          "synthetic constraint failure",
          {
            code: "P2003",
            clientVersion: "test",
          },
        ),
      )
      .mockRejectedValueOnce(connectionFailure);
    const repository = new PrismaTriageRepository({
      documento: { create },
    } as unknown as Database);

    await expect(repository.record(triage)).rejects.toMatchObject({
      name: "TriageWriteRejected",
    });
    await expect(repository.record(triage)).rejects.toBe(connectionFailure);
  });
});
