import { describe, expect, it, vi } from "vitest";

import {
  customerForViewer,
  identifyCustomer,
} from "./customer-identification.js";
import type {
  CustomerDirectory,
  CustomerRecord,
} from "./customer-identification.js";

type CustomerEvidence = Parameters<typeof identifyCustomer>[0];

function customer(
  number: number,
  razaoSocial: string,
  status: CustomerRecord["status"] = "ATIVO",
): CustomerRecord {
  const serial = String(number);
  return {
    id: "10000000-0000-4000-8000-" + serial.padStart(12, "0"),
    codigoErp: "C" + serial.padStart(4, "0"),
    razaoSocial,
    cnpj: serial.padStart(12, "0") + "00",
    cidade: "Recife",
    uf: "PE",
    codigoVendedor: "V001",
    status,
  };
}

function directoryFor(...registry: CustomerRecord[]) {
  return {
    findContractTerms: vi.fn().mockResolvedValue([]),
    findByCnpj: vi.fn<CustomerDirectory["findByCnpj"]>((cnpj) =>
      Promise.resolve(registry.find((record) => record.cnpj === cnpj) ?? null),
    ),
    listForNameSearch: vi
      .fn<CustomerDirectory["listForNameSearch"]>()
      .mockResolvedValue(registry),
  };
}

function evidence(overrides: Partial<CustomerEvidence>): CustomerEvidence {
  return {
    cnpjNoDocumento: null,
    nomeNoDocumento: null,
    clienteIndicado: null,
    ...overrides,
  };
}

describe("triage customer identification", () => {
  it("reports contract expiry for the identified customer and clears it after renewal", async () => {
    const registered = customer(42, "Expired customer");
    const contracts = [{ inicio: "2000-01-01", fim: "2001-12-31" }];
    const directory = {
      ...directoryFor(registered),
      findContractTerms: vi.fn().mockResolvedValue(contracts),
    };
    const input = evidence({ cnpjNoDocumento: registered.cnpj });
    expect((await identifyCustomer(input, directory)).alertas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ categoria: "CONTRATO_VENCIDO" }),
      ]),
    );
    contracts.push({ inicio: "2090-01-01", fim: "2091-12-31" });
    expect((await identifyCustomer(input, directory)).alertas).toEqual([]);
  });

  it("decides contract expiry on the business date it is given", async () => {
    const registered = customer(43, "Ends today");
    const directory = {
      ...directoryFor(registered),
      findContractTerms: vi
        .fn()
        .mockResolvedValue([{ inicio: "2026-01-01", fim: "2026-12-09" }]),
    };
    const input = evidence({ cnpjNoDocumento: registered.cnpj });

    expect(
      (await identifyCustomer(input, directory, "2026-12-09")).alertas,
    ).toEqual([]);
    expect(
      (await identifyCustomer(input, directory, "2026-12-10")).alertas,
    ).toEqual([
      expect.objectContaining({
        categoria: "CONTRATO_VENCIDO",
        detalhe:
          "O contrato do cliente venceu em 09/12/2026. O pedido não pode ser enviado até a renovação do contrato.",
      }),
    ]);
  });

  it("matches the complete CNPJ ignoring document punctuation", async () => {
    const registered = customer(2, "Elétrica Cabo");
    const directory = directoryFor(registered);

    const found = await identifyCustomer(
      evidence({ cnpjNoDocumento: "00.000.000/0002-00" }),
      directory,
    );

    expect(directory.findByCnpj).toHaveBeenCalledExactlyOnceWith(
      registered.cnpj,
    );
    expect(directory.listForNameSearch).not.toHaveBeenCalled();
    expect(found).toMatchObject({
      identificacao: "CNPJ",
      cliente: { id: registered.id },
      candidatos: [],
      alertas: [],
    });
  });

  it("matches the complete CNPJ when the document text keeps its label", async () => {
    const registered = customer(2, "Elétrica Cabo");
    const directory = directoryFor(registered);

    const found = await identifyCustomer(
      evidence({ cnpjNoDocumento: "CNPJ: 00.000.000/0002-00" }),
      directory,
    );

    expect(directory.findByCnpj).toHaveBeenCalledExactlyOnceWith(
      registered.cnpj,
    );
    expect(found).toMatchObject({
      identificacao: "CNPJ",
      cliente: { id: registered.id },
    });
  });

  it("reports CNPJ when the matching customer was also indicated at upload", async () => {
    const registered = customer(2, "Elétrica Cabo");

    await expect(
      identifyCustomer(
        evidence({
          cnpjNoDocumento: registered.cnpj,
          clienteIndicado: registered,
        }),
        directoryFor(registered),
      ),
    ).resolves.toMatchObject({
      identificacao: "CNPJ",
      cliente: { id: registered.id },
      alertas: [],
    });
  });

  it("gives a different registered CNPJ priority over the indicated customer and flags the conflict", async () => {
    const indicated = customer(1, "Pedidos Um");
    const registered = customer(2, "Elétrica Cabo");

    const found = await identifyCustomer(
      evidence({
        cnpjNoDocumento: registered.cnpj,
        clienteIndicado: indicated,
      }),
      directoryFor(indicated, registered),
    );

    expect(found.identificacao).toBe("CNPJ");
    expect(found.cliente?.id).toBe(registered.id);
    expect(found.alertas).toEqual([
      {
        categoria: "NOME_DIFERENTE_DO_CADASTRO",
        detalhe: "O CNPJ do documento é de um cliente diferente do indicado.",
      },
    ]);
  });

  it("retains a compatible upload indication without automatically matching by name", async () => {
    const indicated = customer(1, "Elétrica Cabo Ltda");
    const directory = directoryFor(indicated);

    await expect(
      identifyCustomer(
        evidence({
          nomeNoDocumento: "ELÉTRICA cabo",
          clienteIndicado: indicated,
        }),
        directory,
      ),
    ).resolves.toMatchObject({
      identificacao: "INDICADO",
      cliente: { id: indicated.id },
      candidatos: [],
    });
    expect(directory.listForNameSearch).not.toHaveBeenCalled();
  });

  it.each(["12.345.678/0001", "12.ABC.345/01DE-35"])(
    "keeps a compatible indication when the CNPJ text %s is not a complete CNPJ",
    async (cnpjNoDocumento) => {
      const indicated = customer(1, "Elétrica Cabo Ltda");
      const directory = directoryFor(indicated);

      await expect(
        identifyCustomer(
          evidence({
            cnpjNoDocumento,
            nomeNoDocumento: "Elétrica Cabo",
            clienteIndicado: indicated,
          }),
          directory,
        ),
      ).resolves.toMatchObject({
        identificacao: "INDICADO",
        cliente: { id: indicated.id },
        cnpjNoDocumento,
      });
    },
  );

  it("keeps the upload indication when classification supplies no customer evidence", async () => {
    const indicated = customer(1, "Elétrica Cabo");

    await expect(
      identifyCustomer(
        evidence({ clienteIndicado: indicated }),
        directoryFor(indicated),
      ),
    ).resolves.toMatchObject({
      identificacao: "INDICADO",
      cliente: { id: indicated.id },
      candidatos: [],
    });
  });

  it("preserves an unregistered conflicting CNPJ and includes the indication among matching candidates", async () => {
    const indicated = customer(1, "Cabo Elétrica");
    const candidate = customer(3, "Elétrica Cabo");
    const cnpjNoDocumento = "00.000.000/0002-00";

    await expect(
      identifyCustomer(
        evidence({
          cnpjNoDocumento,
          nomeNoDocumento: "Cabo Elétrica",
          clienteIndicado: indicated,
        }),
        directoryFor(indicated, candidate),
      ),
    ).resolves.toMatchObject({
      identificacao: "NOME",
      cliente: null,
      cnpjNoDocumento,
      candidatos: [{ id: indicated.id }, { id: candidate.id }],
    });
  });

  it("preserves the conflicting CNPJ without selecting a customer if no name matches", async () => {
    const indicated = customer(1, "Pedidos Um");
    const cnpjNoDocumento = "00.000.000/0002-00";

    await expect(
      identifyCustomer(
        evidence({
          cnpjNoDocumento,
          nomeNoDocumento: "Cabo Elétrica",
          clienteIndicado: indicated,
        }),
        directoryFor(indicated),
      ),
    ).resolves.toMatchObject({
      identificacao: "NAO_IDENTIFICADO",
      cliente: null,
      cnpjNoDocumento,
      candidatos: [],
    });
  });

  it("offers name candidates when the name conflicts with the indication and there is no CNPJ", async () => {
    const indicated = customer(1, "Cabo Comércio");
    const candidate = customer(2, "Elétrica Cabo");

    await expect(
      identifyCustomer(
        evidence({
          nomeNoDocumento: "Cabo Elétrica",
          clienteIndicado: indicated,
        }),
        directoryFor(indicated, candidate),
      ),
    ).resolves.toMatchObject({
      identificacao: "NOME",
      cliente: null,
      candidatos: [{ id: candidate.id }],
    });
  });

  it("returns two candidates using whole words without differences in accents or case", async () => {
    const first = customer(2, "Comércio Életrica Cabo");
    const second = customer(3, "CABO Eletrica Ltda");
    const partial = customer(1, "CABOS Elétrica");

    const found = await identifyCustomer(
      evidence({ nomeNoDocumento: "cábo elétrica" }),
      directoryFor(second, partial, first),
    );

    expect(found.identificacao).toBe("NOME");
    expect(found.cliente).toBeNull();
    expect(found.candidatos.map(({ id }) => id)).toEqual([first.id, second.id]);
    expect(found.candidatos[0]).not.toHaveProperty("status");
    expect(found.candidatos[0]).not.toHaveProperty("naCarteira");
    expect(found.alertas).toEqual([]);
  });

  it("ranks an exact normalized name first and breaks ties by ERP code for the five candidates", async () => {
    const exact = customer(99, "Cábo Elétrica");
    const others = [7, 5, 8, 3, 1, 2].map((number) =>
      customer(number, "Cabo Elétrica Distribuidora"),
    );

    const found = await identifyCustomer(
      evidence({ nomeNoDocumento: "CABO ELETRICA" }),
      directoryFor(...others, exact),
    );

    expect(found.identificacao).toBe("NOME");
    expect(found.cliente).toBeNull();
    expect(found.candidatos.map(({ codigoErp }) => codigoErp)).toEqual([
      "C0099",
      "C0001",
      "C0002",
      "C0003",
      "C0005",
    ]);
  });

  it("reports an unidentified document when the registry contains no candidate", async () => {
    await expect(
      identifyCustomer(
        evidence({ nomeNoDocumento: "Cliente Sem Cadastro" }),
        directoryFor(customer(1, "Cliente Distinto")),
      ),
    ).resolves.toMatchObject({
      identificacao: "NAO_IDENTIFICADO",
      cliente: null,
      candidatos: [],
      alertas: [],
    });
  });

  it.each([
    ["BLOQUEADO", "CLIENTE_BLOQUEADO", "O cliente está bloqueado no ERP."],
    ["INATIVO", "CLIENTE_INATIVO", "O cliente está inativo no ERP."],
  ] as const)(
    "flags an indicated customer with status %s",
    async (status, category, detail) => {
      const indicated = customer(1, "Elétrica Cabo", status);

      const found = await identifyCustomer(
        evidence({ clienteIndicado: indicated }),
        directoryFor(indicated),
      );

      expect(found.cliente?.id).toBe(indicated.id);
      expect(found.alertas).toEqual([{ categoria: category, detalhe: detail }]);
    },
  );

  it("calculates portfolio membership independently for each viewer", () => {
    const registered = customer(1, "Elétrica Cabo");

    expect(
      customerForViewer(registered, { papel: "GERENTE", codigosVendedor: [] }),
    ).toMatchObject({ id: registered.id, naCarteira: true });
    expect(
      customerForViewer(registered, {
        papel: "VENDEDOR",
        codigosVendedor: ["V001"],
      }),
    ).toMatchObject({ id: registered.id, naCarteira: true });
    expect(
      customerForViewer(registered, {
        papel: "VENDEDOR",
        codigosVendedor: ["V002"],
      }),
    ).toMatchObject({ id: registered.id, naCarteira: false });
    expect(
      customerForViewer(registered, {
        papel: "VENDEDOR",
        codigosVendedor: ["V002", "V001"],
      }),
    ).toMatchObject({ id: registered.id, naCarteira: true });
  });
});
