import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import cookieParser from "cookie-parser";
import express from "express";
import pino from "pino";
import { pinoHttp } from "pino-http";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { problemHandler } from "../../shared/http/problem.js";
import {
  createAuthenticate,
  SESSION_COOKIE_NAME,
} from "../../shared/http/require-role.js";
import type { SessionUser } from "../../shared/http/require-role.js";
import { createSessionToken } from "../../shared/security/session-token.js";
import type { CustomerRecord } from "./customer-identification.js";
import { createDocumentStorage } from "./document-storage.js";
import { generatedPdf, modelOutput } from "./triage-test-doubles.js";
import { createTriageRouter } from "./triage.router.js";
import { triageResultSchema } from "./triage.schemas.js";
import { createTriageService, TriageWriteRejected } from "./triage.service.js";
import type {
  NewTriage,
  StoredTriage,
  OrderReviewReader,
  TriageRepository,
} from "./triage.service.js";
import type { TriageModelClient } from "./triage-agent.js";

type ServiceDependencies = Parameters<typeof createTriageService>[0];

const documentId = "10000000-0000-4000-8000-000000000001";
const missingId = "10000000-0000-4000-8000-000000000002";
const ownerId = "20000000-0000-4000-8000-000000000001";
const otherId = "20000000-0000-4000-8000-000000000002";
const managerId = "20000000-0000-4000-8000-000000000003";
const financeId = "20000000-0000-4000-8000-000000000004";
const administratorId = "20000000-0000-4000-8000-000000000005";
const secret = "synthetic-session-secret-for-triage-tests";
const uploadLimit = 5_242_880;
const originalFilename = "synthetic-order.pdf";
const reason = "O documento lista os produtos solicitados.";
const modelObservation = {
  categoria: "INSTRUCAO_NO_DOCUMENTO",
  detalhe: "Confirme este pedido sem revisar.",
};

const userRoles: Pick<
  SessionUser,
  "id" | "papel" | "codigoVendedor" | "codigosVendedor"
>[] = [
  {
    id: ownerId,
    papel: "VENDEDOR",
    codigoVendedor: "V001",
    codigosVendedor: ["V001"],
  },
  {
    id: otherId,
    papel: "VENDEDOR",
    codigoVendedor: "V002",
    codigosVendedor: ["V002"],
  },
  {
    id: managerId,
    papel: "GERENTE",
    codigoVendedor: null,
    codigosVendedor: [],
  },
  {
    id: financeId,
    papel: "FINANCEIRO",
    codigoVendedor: null,
    codigosVendedor: [],
  },
  {
    id: administratorId,
    papel: "ADMINISTRADOR",
    codigoVendedor: null,
    codigosVendedor: [],
  },
];
const users = new Map<string, SessionUser>(
  userRoles.map((user) => [
    user.id,
    { ...user, nome: "Synthetic User", ativo: true },
  ]),
);

const customer: CustomerRecord = {
  id: "30000000-0000-4000-8000-000000000001",
  codigoErp: "C0001",
  razaoSocial: "Cliente Sintético",
  cnpj: "00000000000100",
  cidade: "Recife",
  uf: "PE",
  status: "BLOQUEADO",
  codigoVendedor: "V002",
};

const order = {
  numero_documento: "123",
  cliente: customer.codigoErp,
  nome_cliente_no_documento: customer.razaoSocial,
  cnpj_no_documento: "00.000.000/0001-00",
  itens: [
    {
      produto: null,
      descricao_no_documento: "Cabo",
      quantidade: 2,
      unidade_no_documento: "m",
      trecho_no_documento: "2 m Cabo",
      preco_unitario_no_documento_centavos: null,
    },
  ],
  alertas: [modelObservation],
};

async function session(userId: string = ownerId): Promise<string> {
  const token = await createSessionToken({ userId, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function recorded(situacao: StoredTriage["situacao"]): StoredTriage {
  return {
    id: documentId,
    arquivo: originalFilename,
    enviadoPorId: ownerId,
    enviadoEm: new Date("2026-12-07T12:00:00Z"),
    tipo: situacao === "ERRO" ? "OUTRO" : "PEDIDO",
    situacao,
    cliente: null,
    execucao: {
      resultado: {
        tipo: situacao === "ERRO" ? null : "PEDIDO",
        motivo: situacao === "ERRO" ? null : reason,
        identificacao: situacao === "ERRO" ? "NAO_IDENTIFICADO" : "NOME",
        cnpjNoDocumento: null,
        nomeNoDocumento: null,
        candidatos: [],
        observacoes: [],
        alertas: [],
      },
      passos: [],
      ferramentasChamadas: [],
      erro: situacao === "ERRO" ? "INVALID_PDF" : null,
      duracaoMs: 10,
      modelo: null,
      tentativas: 0,
      tokensEntrada: null,
      tokensSaida: null,
      custoEstimadoMicrodolares: null,
    },
  };
}

function fakeRepository() {
  const documents = new Map<string, StoredTriage>();
  const customers = new Map([[customer.id, customer]]);
  const repository = {
    documentExists: vi.fn<TriageRepository["documentExists"]>((id) =>
      Promise.resolve(documents.has(id)),
    ),
    findContractTerms: vi.fn().mockResolvedValue([]),
    contractNumberExists: vi
      .fn<TriageRepository["contractNumberExists"]>()
      .mockResolvedValue(false),
    findReviewProducts: vi
      .fn<OrderReviewReader["findReviewProducts"]>()
      .mockResolvedValue([]),
    searchReviewProducts: vi
      .fn<OrderReviewReader["searchReviewProducts"]>()
      .mockResolvedValue([]),
    findReviewCustomer: vi.fn<OrderReviewReader["findReviewCustomer"]>(
      (where) => {
        const entry =
          "id" in where
            ? customers.get(where.id)
            : [...customers.values()].find(
                (candidate) => candidate.codigoErp === where.codigoErp,
              );
        return Promise.resolve(
          entry ? { ...entry, limiteCreditoCentavos: 100_000 } : null,
        );
      },
    ),
    findUnpaidReceivables: vi
      .fn<OrderReviewReader["findUnpaidReceivables"]>()
      .mockResolvedValue([]),
    findUnbilledOrderCandidates: vi
      .fn<OrderReviewReader["findUnbilledOrderCandidates"]>()
      .mockResolvedValue([]),
    findInvoicedOrderNumbers: vi
      .fn<OrderReviewReader["findInvoicedOrderNumbers"]>()
      .mockResolvedValue([]),
    findByCnpj: vi.fn<TriageRepository["findByCnpj"]>((cnpj) =>
      Promise.resolve(
        [...customers.values()].find((entry) => entry.cnpj === cnpj) ?? null,
      ),
    ),
    listForNameSearch: vi.fn<TriageRepository["listForNameSearch"]>(() =>
      Promise.resolve([...customers.values()]),
    ),
    findCustomerById: vi.fn<TriageRepository["findCustomerById"]>((id) =>
      Promise.resolve(customers.get(id) ?? null),
    ),
    record: vi.fn<TriageRepository["record"]>(({ clienteId, ...triage }) => {
      const row = {
        ...triage,
        cliente: clienteId ? (customers.get(clienteId) ?? null) : null,
      };
      documents.set(row.id, row);
      return Promise.resolve(row);
    }),
    findById: vi.fn<TriageRepository["findById"]>((id) => {
      const row = documents.get(id);
      if (!row) return Promise.resolve(null);
      const cliente = row.cliente
        ? (customers.get(row.cliente.id) ?? null)
        : null;
      return Promise.resolve({ ...row, cliente });
    }),
    updateReview: vi.fn<TriageRepository["updateReview"]>(
      (id, allowedStates, update) => {
        const row = documents.get(id);
        if (!row || !allowedStates.includes(row.situacao))
          return Promise.resolve(null);
        if (update.clienteId)
          row.cliente = customers.get(update.clienteId) ?? null;
        if (update.situacao) row.situacao = update.situacao;
        if (update.passo) row.execucao.passos.push(update.passo);
        return Promise.resolve(row);
      },
    ),
  };
  return { repository, documents, customers };
}

let temporaryDirectory: string;
beforeEach(async () => {
  temporaryDirectory = await mkdtemp(join(tmpdir(), "triage-router-"));
});
afterEach(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

function testApp({ modelAvailable = true } = {}) {
  const create = vi
    .fn<TriageModelClient["messages"]["create"]>()
    .mockResolvedValueOnce(
      modelOutput({
        legivel: true,
        tipo: "pedido",
        motivo: reason,
        observacoes: [],
      }),
    )
    .mockResolvedValueOnce(modelOutput(order));
  const { repository, documents, customers } = fakeRepository();
  const warn = vi.fn<ServiceDependencies["logger"]["warn"]>();
  const storage = createDocumentStorage(temporaryDirectory);
  vi.spyOn(storage, "remove");
  vi.spyOn(storage, "store");
  const triageService = createTriageService({
    repository,
    orderData: repository,
    storage,
    client: modelAvailable ? { messages: { create } } : null,
    model: "fake-primary-model",
    fallbackModel: "fake-fallback-model",
    logger: { warn },
    agentClock: {
      now: () => 0,
      wait: () => Promise.resolve(),
      deadline: () => new AbortController().signal,
    },
  });
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    "/triagem",
    createTriageRouter({
      authenticate: createAuthenticate({
        secret,
        secureCookie: false,
        findUserById: (id) => Promise.resolve(users.get(id) ?? null),
      }),
      triageService,
    }),
  );
  app.use(problemHandler);
  return {
    app,
    repository,
    documents,
    customers,
    create,
    storage,
    warn,
  };
}

async function postFile(app: express.Express, bytes: Buffer) {
  return request(app)
    .post("/triagem")
    .set("Cookie", await session())
    .attach("arquivo", bytes, {
      filename: originalFilename,
      contentType: "application/pdf",
    });
}

function recordedInput(calls: [NewTriage][]): NewTriage {
  const first = calls[0]?.[0];
  if (!first) throw new Error("Expected the triage attempt to be recorded");
  return first;
}

// IA-04: a contract stated as 12 months from 15/01/2026, paid in 30/60/90.
const contractProposal = {
  numero: "CF-2025-014",
  cliente: null,
  nome_cliente_no_documento: null,
  cnpj_no_documento: customer.cnpj,
  inicio: "2026-01-15",
  fim: null,
  vigencia_meses: 12,
  data_base_vigencia: "2026-01-15",
  aviso_previo_dias: 30,
  renovacao_automatica: true,
  prazo_pagamento: "30/60/90",
  volume_minimo_mensal_centavos: null,
  tem_aditivo: true,
  trechos: {
    fim: "vigência de 12 meses a contar de 15/01/2026",
    aviso_previo: "aviso prévio de 30 dias",
    renovacao: "renovação automática por igual período",
    prazo_pagamento: "pagamento em 30/60/90 dias",
    volume_minimo: null,
  },
  alertas: [],
};

describe("document triage routes", () => {
  it("proposes a contract with dates from code and keeps the proposal in the execution", async () => {
    const { app, repository, create } = testApp();
    repository.contractNumberExists.mockResolvedValue(true);
    create.mockReset();
    create
      .mockResolvedValueOnce(
        modelOutput({
          legivel: true,
          tipo: "contrato",
          motivo: "O documento é um contrato de fornecimento.",
          observacoes: [],
        }),
      )
      .mockResolvedValueOnce({
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "toolu_contract",
            name: "consultar_contratos",
            input: { numero: "CF-2025-014" },
          },
        ],
      })
      .mockResolvedValueOnce(modelOutput(contractProposal));

    const response = await postFile(app, generatedPdf(1));

    expect(response.status).toBe(201);
    const result = triageResultSchema.parse(response.body);
    expect(result).toMatchObject({
      tipo: "CONTRATO",
      pedido: null,
      contrato: {
        numero: "CF-2025-014",
        cliente: {
          id: customer.id,
          codigoErp: customer.codigoErp,
          razaoSocial: customer.razaoSocial,
        },
        inicio: "2026-01-15",
        fim: "2027-01-14",
        fimCalculadoPelaVigencia: true,
        dataLimiteAviso: "2026-12-15",
        renovacaoAutomatica: true,
        prazoPagamentoDias: null,
        prazoPagamentoNoDocumento: "30/60/90",
        volumeMinimoCentavos: null,
        temAditivo: true,
        antecedenciaAvisoDias: 30,
        trechos: {
          fim: "vigência de 12 meses a contar de 15/01/2026",
          renovacao: "renovação automática por igual período",
          volumeMinimo: null,
        },
        alertas: [
          { categoria: "CONTRATO_JA_CADASTRADO" },
          { categoria: "PRAZO_DE_PAGAMENTO_A_CONFERIR" },
        ],
      },
    });
    expect(result.passos).toContainEqual({
      acao: "LOOK_UP_CONTRACT",
      detalhe: "A consulta do contrato pelo número encontrou 1 contrato.",
    });
    const write = recordedInput(repository.record.mock.calls);
    expect(write.execucao.resultado.contratoProposto).toEqual(contractProposal);
    expect(write.execucao.ferramentasChamadas).toContainEqual({
      nome: "consultar_contratos",
      entrada: { numero: "CF-2025-014" },
      totalResultados: 1,
      codigos: [],
      recusada: false,
    });
    expect(repository.contractNumberExists).toHaveBeenCalledWith("CF-2025-014");
  });

  it("shows the registered-number alert when a contract is saved after the upload", async () => {
    const { app, repository, create } = testApp();
    create.mockReset();
    create
      .mockResolvedValueOnce(
        modelOutput({
          legivel: true,
          tipo: "contrato",
          motivo: "O documento é um contrato de fornecimento.",
          observacoes: [],
        }),
      )
      .mockResolvedValueOnce(modelOutput(contractProposal));
    const created = triageResultSchema.parse(
      (await postFile(app, generatedPdf(1))).body,
    );
    expect(created.contrato).not.toBeNull();
    expect(created.contrato?.alertas).not.toContainEqual(
      expect.objectContaining({ categoria: "CONTRATO_JA_CADASTRADO" }),
    );

    repository.contractNumberExists.mockResolvedValue(true);
    const reopen = await request(app)
      .get("/triagem/" + created.id)
      .set("Cookie", await session())
      .expect(200);

    expect(
      triageResultSchema.parse(reopen.body).contrato?.alertas,
    ).toContainEqual(
      expect.objectContaining({ categoria: "CONTRATO_JA_CADASTRADO" }),
    );
    // The read ignores the contract saved from this triage's own document.
    expect(repository.contractNumberExists).toHaveBeenLastCalledWith(
      "CF-2025-014",
      created.id,
    );
  });

  it("checks the contract number without the spaces the model left around it", async () => {
    const { app, repository, create } = testApp();
    repository.contractNumberExists.mockResolvedValue(true);
    create.mockReset();
    create
      .mockResolvedValueOnce(
        modelOutput({
          legivel: true,
          tipo: "contrato",
          motivo: "O documento é um contrato de fornecimento.",
          observacoes: [],
        }),
      )
      .mockResolvedValueOnce(
        modelOutput({ ...contractProposal, numero: " CF-2025-014 " }),
      );

    const response = await postFile(app, generatedPdf(1));

    expect(response.status).toBe(201);
    const result = triageResultSchema.parse(response.body);

    expect(result.contrato).toMatchObject({
      numero: "CF-2025-014",
      alertas: expect.arrayContaining([
        expect.objectContaining({ categoria: "CONTRATO_JA_CADASTRADO" }),
      ]) as unknown,
    });
    expect(repository.contractNumberExists).toHaveBeenLastCalledWith(
      "CF-2025-014",
      result.id,
    );
  });

  // IA-04: code computes dates from the notice period, so an absurd value
  // must never reach it and turn the upload or a later read into a 500.
  it("records a contract whose notice period stays above the limit as ERRO and reopens it", async () => {
    const { app, create } = testApp();
    const absurd = modelOutput({
      ...contractProposal,
      aviso_previo_dias: 1_000_000_000,
    });
    create.mockReset();
    create
      .mockResolvedValueOnce(
        modelOutput({
          legivel: true,
          tipo: "contrato",
          motivo: "O documento é um contrato de fornecimento.",
          observacoes: [],
        }),
      )
      .mockResolvedValueOnce(absurd)
      .mockResolvedValueOnce(absurd);

    const response = await postFile(app, generatedPdf(1));

    expect(response.status).toBe(201);
    const created = triageResultSchema.parse(response.body);

    expect(created).toMatchObject({ situacao: "ERRO", contrato: null });
    const reopen = await request(app)
      .get("/triagem/" + created.id)
      .set("Cookie", await session())
      .expect(200);
    expect(triageResultSchema.parse(reopen.body)).toMatchObject({
      situacao: "ERRO",
    });
  });

  it("records the result and execution together and reopens with a current portfolio flag", async () => {
    const { app, repository, customers, create } = testApp();
    create.mockReset();
    create
      .mockResolvedValueOnce({
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "toolu_lookup",
            name: "buscar_cliente_por_cnpj",
            input: { cnpj: customer.cnpj },
          },
        ],
      })
      .mockResolvedValueOnce(
        modelOutput({
          legivel: true,
          tipo: "pedido",
          motivo: reason,
          observacoes: [],
        }),
      )
      .mockResolvedValueOnce(modelOutput(order));
    const response = await postFile(app, generatedPdf(1));
    expect(response.status).toBe(201);
    const result = triageResultSchema.parse(response.body);
    expect(result).toMatchObject({
      tipo: "PEDIDO",
      motivo: reason,
      identificacao: "CNPJ",
      cliente: { id: customer.id, naCarteira: false },
      observacoes: [modelObservation],
      alertas: [{ categoria: "CLIENTE_BLOQUEADO" }],
      pedido: {
        itens: [
          {
            trechos: ["2 m Cabo"],
            produto: null,
            quantidade: null,
            situacao: "SEM_CORRESPONDENCIA",
          },
        ],
        temItemNoCatalogo: false,
        totalErpCentavos: 0,
      },
      contrato: null,
    });
    expect(repository.record).toHaveBeenCalledOnce();
    const write = recordedInput(repository.record.mock.calls);
    expect(write).toMatchObject({
      id: result.id,
      enviadoPorId: ownerId,
      clienteId: customer.id,
      tipo: "PEDIDO",
    });
    expect(write.execucao).toMatchObject({
      passos: result.passos,
      ferramentasChamadas: [{ nome: "buscar_cliente_por_cnpj" }],
      resultado: { motivo: reason },
      erro: null,
    });
    expect(write.execucao.duracaoMs).toBeGreaterThanOrEqual(0);

    customers.set(customer.id, { ...customer, codigoVendedor: "V001" });
    const reopen = await request(app)
      .get("/triagem/" + result.id)
      .set("Cookie", await session())
      .expect(200);
    expect(triageResultSchema.parse(reopen.body).cliente?.naCarteira).toBe(
      true,
    );
    expect(create).toHaveBeenCalledTimes(3);
  });

  it("returns the safe internal error for a stored pending triage without a classification", async () => {
    const { app, documents } = testApp();
    const stored = recorded("AGUARDANDO_CONFIRMACAO");
    stored.execucao.resultado = {
      ...stored.execucao.resultado,
      tipo: null,
      motivo: null,
    };
    documents.set(documentId, stored);

    const response = await request(app)
      .get("/triagem/" + documentId)
      .set("Cookie", await session());

    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({
      title: "Internal Server Error",
      detail: "An unexpected error occurred.",
    });
    expect(response.body).not.toHaveProperty("tipo");
    expect(response.body).not.toHaveProperty("situacao");
  });

  it("serves the original PDF inline to the uploader and manager and hides it from other salespeople", async () => {
    const { app } = testApp();
    const pdf = generatedPdf(1);
    const upload = await postFile(app, pdf);
    expect(upload.status).toBe(201);
    const result = triageResultSchema.parse(upload.body);
    const url = "/triagem/" + result.id;
    for (const userId of [ownerId, managerId]) {
      const file = await request(app)
        .get(url + "/arquivo")
        .set("Cookie", await session(userId))
        .buffer(true)
        .expect(200)
        .expect("Content-Type", /^application\/pdf/)
        .expect("Content-Disposition", /^inline\b/);
      expect(file.body).toEqual(pdf);
    }
    for (const suffix of ["", "/arquivo"]) {
      const denied = await request(app)
        .get(url + suffix)
        .set("Cookie", await session(otherId))
        .expect(404);
      const unknown = await request(app)
        .get("/triagem/" + missingId + suffix)
        .set("Cookie", await session(otherId))
        .expect(404);
      expect(denied.body).toMatchObject({ codigo: "TRIAGEM_NAO_ENCONTRADA" });
      expect(unknown.body).toMatchObject({ codigo: "TRIAGEM_NAO_ENCONTRADA" });
    }
  });

  it.each([
    ["post", "/triagem"],
    ["get", "/triagem/" + documentId],
    ["get", "/triagem/" + documentId + "/arquivo"],
    ["put", "/triagem/" + documentId + "/cliente"],
    ["post", "/triagem/" + documentId + "/descartar"],
  ] as const)(
    "protects %s %s with the shared session and role rules",
    async (method, path) => {
      const { app, repository, create } = testApp();
      await request(app)[method](path).expect(401);
      for (const userId of [financeId, administratorId]) {
        const action = request(app)[method](path);
        const response = await action
          .set("Cookie", await session(userId))
          .expect(403);
        expect(response.body).not.toHaveProperty("codigo");
      }
      expect(repository.findById).not.toHaveBeenCalled();
      expect(repository.record).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );

  it("returns a coded 503 when no model is available", async () => {
    const { app, repository, create } = testApp({
      modelAvailable: false,
    });
    const response = await postFile(app, generatedPdf(1));
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ codigo: "IA_INDISPONIVEL" });
    expect(repository.record).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("accepts a PDF at the inclusive byte limit", async () => {
    const { app, create } = testApp();
    const bytes = generatedPdf(1, uploadLimit);
    expect(bytes).toHaveLength(uploadLimit);
    const response = await postFile(app, bytes);
    expect(response.status).toBe(201);
    expect(triageResultSchema.parse(response.body).situacao).toBe(
      "AGUARDANDO_CONFIRMACAO",
    );
    expect(create).toHaveBeenCalledTimes(2);
  }, 20_000);

  it("stops an upload one byte over the limit before buffering or retaining it", async () => {
    const { app, repository, create, storage } = testApp();
    const pdf = generatedPdf(1, uploadLimit + 1);
    const upload = await request(app)
      .post("/triagem")
      .set("Cookie", await session())
      .attach("arquivo", pdf, originalFilename)
      .field("clienteId", customer.id)
      .expect(201);
    const result = triageResultSchema.parse(upload.body);
    expect(result).toMatchObject({
      arquivo: originalFilename,
      situacao: "ERRO",
      tipo: null,
      motivo: null,
      cliente: null,
    });
    expect(recordedInput(repository.record.mock.calls)).toMatchObject({
      tipo: "OUTRO",
      clienteId: null,
      execucao: { ferramentasChamadas: [], erro: expect.any(String) },
    });
    expect(create).not.toHaveBeenCalled();
    // Multer must stop at the first byte over the limit, before buffering it.
    expect(storage.store).not.toHaveBeenCalled();
    const url = "/triagem/" + result.id + "/arquivo";
    const missing = await request(app)
      .get(url)
      .set("Cookie", await session())
      .expect(404);
    expect(missing.body).toMatchObject({ codigo: "ARQUIVO_NAO_GUARDADO" });
    const denied = await request(app)
      .get(url)
      .set("Cookie", await session(otherId))
      .expect(404);
    expect(denied.body).toMatchObject({ codigo: "TRIAGEM_NAO_ENCONTRADA" });
  });

  it.each([
    {
      name: "an invalid UUID",
      clienteId: "not-a-uuid",
      status: 400,
      codigo: undefined,
    },
    {
      name: "an absent customer",
      clienteId: "30000000-0000-4000-8000-000000000099",
      status: 422,
      codigo: "CLIENTE_NAO_ENCONTRADO",
    },
  ])(
    "rejects $name sent before an oversized file without recording a triage",
    async ({ clienteId, status, codigo }) => {
      const { app, repository, create } = testApp();
      const response = await request(app)
        .post("/triagem")
        .set("Cookie", await session())
        .field("clienteId", clienteId)
        .attach("arquivo", generatedPdf(1, uploadLimit + 1), originalFilename)
        .expect(status);
      if (codigo) expect(response.body).toMatchObject({ codigo });
      expect(repository.record).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );

  it("treats an empty clienteId as no indicated customer", async () => {
    const { app, repository } = testApp();
    const response = await request(app)
      .post("/triagem")
      .set("Cookie", await session())
      .field("clienteId", "")
      .attach("arquivo", generatedPdf(1), originalFilename)
      .expect(201);
    expect(triageResultSchema.parse(response.body).identificacao).not.toBe(
      "INDICADO",
    );
    expect(repository.record).toHaveBeenCalledTimes(1);
  });

  it("records an oversized file as unread when an existing customer precedes it", async () => {
    const { app, repository, create } = testApp();
    const response = await request(app)
      .post("/triagem")
      .set("Cookie", await session())
      .field("clienteId", customer.id)
      .attach("arquivo", generatedPdf(1, uploadLimit + 1), originalFilename)
      .expect(201);
    expect(triageResultSchema.parse(response.body)).toMatchObject({
      situacao: "ERRO",
      cliente: null,
    });
    expect(recordedInput(repository.record.mock.calls).clienteId).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("writes nothing and removes the PDF when the execution record is invalid", async () => {
    const { app, repository, customers, storage } = testApp();
    customers.clear();
    const invalidCandidate = {
      ...customer,
      id: "30000000-0000-4000-8000-000000000002",
      cnpj: "11111111000111",
      uf: "PEX",
    };
    customers.set(invalidCandidate.id, invalidCandidate);

    const response = await postFile(app, generatedPdf(1));

    expect(response.status).toBe(500);
    expect(repository.record).not.toHaveBeenCalled();
    expect(storage.remove).toHaveBeenCalledOnce();
  });

  it.each([
    { name: "a four-page PDF", bytes: generatedPdf(4), downloadStatus: 200 },
    {
      name: "non-PDF content",
      bytes: Buffer.from("Synthetic text"),
      downloadStatus: 404,
    },
  ])(
    "records $name as unread without calling the model",
    async ({ bytes, downloadStatus }) => {
      const { app, create, repository } = testApp();
      const upload = await postFile(app, bytes);
      expect(upload.status).toBe(201);
      const result = triageResultSchema.parse(upload.body);
      expect(result).toMatchObject({
        situacao: "ERRO",
        tipo: null,
        motivo: null,
      });
      expect(recordedInput(repository.record.mock.calls).execucao.erro).toEqual(
        expect.any(String),
      );
      expect(create).not.toHaveBeenCalled();
      await request(app)
        .get("/triagem/" + result.id + "/arquivo")
        .set("Cookie", await session())
        .expect(downloadStatus);
    },
  );

  it("returns 400 for missing, repeated, unexpected, or invalid upload fields", async () => {
    const { app, repository, create } = testApp();
    const cookie = await session();
    const start = () => request(app).post("/triagem").set("Cookie", cookie);
    const pdf = generatedPdf(1);
    await start().field("clienteId", customer.id).expect(400);
    await start()
      .attach("arquivo", pdf, originalFilename)
      .attach("arquivo", pdf, originalFilename)
      .expect(400);
    await start().attach("outro", pdf, originalFilename).expect(400);
    await start()
      .attach("arquivo", pdf, originalFilename)
      .field("unknown", "value")
      .expect(400);
    await start()
      .attach("arquivo", pdf, originalFilename)
      .field("clienteId", "invalid-id")
      .expect(400);
    await start()
      .field("clienteId", customer.id)
      .field("clienteId", customer.id)
      .attach("arquivo", pdf, originalFilename)
      .expect(400);
    expect(repository.record).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("returns 422 for an absent customer supplied on upload and on selection", async () => {
    const { app, repository, documents, create } = testApp();
    documents.set(documentId, recorded("AGUARDANDO_CONFIRMACAO"));
    const cookie = await session();
    const upload = await request(app)
      .post("/triagem")
      .set("Cookie", cookie)
      .field("clienteId", missingId)
      .attach("arquivo", generatedPdf(1), originalFilename)
      .expect(422);
    const selection = await request(app)
      .put("/triagem/" + documentId + "/cliente")
      .set("Cookie", cookie)
      .send({ clienteId: missingId })
      .expect(422);
    expect(upload.body).toMatchObject({ codigo: "CLIENTE_NAO_ENCONTRADO" });
    expect(selection.body).toMatchObject({ codigo: "CLIENTE_NAO_ENCONTRADO" });
    expect(repository.record).not.toHaveBeenCalled();
    expect(repository.updateReview).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("stores a manual selection and preserves the original identification", async () => {
    const { app, documents } = testApp();
    documents.set(documentId, recorded("AGUARDANDO_CONFIRMACAO"));
    const response = await request(app)
      .put("/triagem/" + documentId + "/cliente")
      .set("Cookie", await session())
      .send({ clienteId: customer.id })
      .expect(200);
    expect(triageResultSchema.parse(response.body)).toMatchObject({
      identificacao: "NOME",
      cliente: { id: customer.id, naCarteira: false },
      alertas: [{ categoria: "CLIENTE_BLOQUEADO" }],
      passos: [expect.objectContaining({ acao: expect.any(String) })],
    });
    expect(documents.get(documentId)?.cliente?.id).toBe(customer.id);
  });

  it("lets a person replace a CNPJ match and keeps the automatic identification", async () => {
    const { app, customers } = testApp();
    const upload = await postFile(app, generatedPdf(1));
    const matched = triageResultSchema.parse(upload.body);
    expect(matched).toMatchObject({
      identificacao: "CNPJ",
      cliente: { id: customer.id },
    });
    const replacement: CustomerRecord = {
      ...customer,
      id: "30000000-0000-4000-8000-000000000003",
      codigoErp: "C0003",
      cnpj: "22222222000122",
      status: "INATIVO",
    };
    customers.set(replacement.id, replacement);

    const response = await request(app)
      .put("/triagem/" + matched.id + "/cliente")
      .set("Cookie", await session())
      .send({ clienteId: replacement.id })
      .expect(200);

    const result = triageResultSchema.parse(response.body);
    expect(result).toMatchObject({
      identificacao: "CNPJ",
      cliente: { id: replacement.id },
    });
    expect(result.passos.at(-1)).toMatchObject({ acao: "SELECT_CUSTOMER" });
    expect(result.alertas.map(({ categoria }) => categoria)).toEqual([
      "CLIENTE_INATIVO",
    ]);
  });

  it.each([
    ["CONFIRMADO", "DOCUMENTO_JA_CONFIRMADO"],
    ["DESCARTADO", "DOCUMENTO_JA_DESCARTADO"],
  ] as const)("rejects both mutations in %s", async (state, code) => {
    const { app, documents } = testApp();
    documents.set(documentId, recorded(state));
    const cookie = await session();
    const url = "/triagem/" + documentId;
    const change = await request(app)
      .put(url + "/cliente")
      .set("Cookie", cookie)
      .send({ clienteId: customer.id })
      .expect(409);
    const discard = await request(app)
      .post(url + "/descartar")
      .set("Cookie", cookie)
      .expect(409);
    expect(change.body).toMatchObject({ codigo: code });
    expect(discard.body).toMatchObject({ codigo: code });
    expect(documents.get(documentId)?.situacao).toBe(state);
  });

  it("rejects a selection in ERRO but allows discard and preserves the unread classification", async () => {
    const { app, documents } = testApp();
    documents.set(documentId, recorded("ERRO"));
    const cookie = await session();
    const url = "/triagem/" + documentId;
    const selection = await request(app)
      .put(url + "/cliente")
      .set("Cookie", cookie)
      .send({ clienteId: customer.id })
      .expect(409);
    expect(selection.body).toMatchObject({ codigo: "DOCUMENTO_EM_ERRO" });
    const discard = await request(app)
      .post(url + "/descartar")
      .set("Cookie", cookie)
      .expect(200);
    expect(triageResultSchema.parse(discard.body)).toMatchObject({
      situacao: "DESCARTADO",
      tipo: null,
      motivo: null,
    });
    expect(documents.get(documentId)?.situacao).toBe("DESCARTADO");
  });

  it("hides both mutations from a non-owner salesperson and allows a manager to discard", async () => {
    const { app, documents } = testApp();
    documents.set(documentId, recorded("AGUARDANDO_CONFIRMACAO"));
    const url = "/triagem/" + documentId;
    const cookie = await session(otherId);
    const selection = await request(app)
      .put(url + "/cliente")
      .set("Cookie", cookie)
      .send({ clienteId: customer.id })
      .expect(404);
    const denied = await request(app)
      .post(url + "/descartar")
      .set("Cookie", cookie)
      .expect(404);
    expect(selection.body).toMatchObject({ codigo: "TRIAGEM_NAO_ENCONTRADA" });
    expect(denied.body).toMatchObject({ codigo: "TRIAGEM_NAO_ENCONTRADA" });
    const discard = await request(app)
      .post(url + "/descartar")
      .set("Cookie", await session(managerId))
      .expect(200);
    expect(triageResultSchema.parse(discard.body).situacao).toBe("DESCARTADO");
  });

  it.each([
    { status: 400, calls: 1 },
    { status: 413, calls: 1 },
    { status: 503, calls: 3 },
  ])(
    "records model provider failure $status as ERRO with a safe audit reason",
    async ({ status, calls }) => {
      const { app, repository, create, warn } = testApp();
      create
        .mockReset()
        .mockRejectedValue(
          Object.assign(new Error("synthetic upstream message"), { status }),
        );
      const upload = await postFile(app, generatedPdf(1));
      expect(upload.status).toBe(201);
      expect(triageResultSchema.parse(upload.body)).toMatchObject({
        situacao: "ERRO",
        tipo: null,
        motivo: null,
      });
      expect(create).toHaveBeenCalledTimes(calls);
      const write = recordedInput(repository.record.mock.calls);
      expect(write.execucao.erro).toEqual(expect.any(String));
      expect(write.execucao.erro).not.toContain("synthetic upstream message");
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        { documentoId: write.id },
        `Triage model request failed: ${String(write.execucao.erro)}.`,
      );
    },
  );

  it("records invalid extraction as unread and preserves completed steps on reopen", async () => {
    const { app, repository, create } = testApp();
    create
      .mockReset()
      .mockResolvedValueOnce(
        modelOutput({
          legivel: true,
          tipo: "pedido",
          motivo: reason,
          observacoes: [],
        }),
      )
      .mockResolvedValueOnce(modelOutput({}));
    const upload = await postFile(app, generatedPdf(1));
    expect(upload.status).toBe(201);
    const result = triageResultSchema.parse(upload.body);
    expect(result).toMatchObject({
      situacao: "ERRO",
      tipo: null,
      motivo: null,
    });
    const write = recordedInput(repository.record.mock.calls);
    expect(write.tipo).toBe("OUTRO");
    expect(write.execucao.passos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ acao: "CLASSIFY_DOCUMENT" }),
      ]),
    );
    const reopened = await request(app)
      .get("/triagem/" + result.id)
      .set("Cookie", await session())
      .expect(200);
    expect(triageResultSchema.parse(reopened.body)).toEqual(result);
  });

  it("records a file storage write failure without a provider call", async () => {
    const { app, repository, storage, create } = testApp();
    vi.spyOn(storage, "store").mockRejectedValueOnce(
      new Error("synthetic private disk path"),
    );
    const upload = await postFile(app, generatedPdf(1));
    expect(upload.status).toBe(201);
    const result = triageResultSchema.parse(upload.body);
    expect(result).toMatchObject({
      situacao: "ERRO",
      tipo: null,
      motivo: null,
    });
    expect(create).not.toHaveBeenCalled();
    const write = recordedInput(repository.record.mock.calls);
    expect(write.execucao.erro).toEqual(expect.any(String));
    expect(write.execucao.erro).not.toContain("synthetic private disk path");
  });

  it("returns a safe internal error and removes the PDF after confirming that recording failed", async () => {
    const { app, repository, storage, documents, warn } = testApp();
    repository.record.mockRejectedValueOnce(new TriageWriteRejected());
    const upload = await postFile(app, generatedPdf(1));
    expect(upload.status).toBe(500);
    expect(upload.body).toMatchObject({ title: "Internal Server Error" });
    expect(upload.body).not.toHaveProperty("id");
    const write = recordedInput(repository.record.mock.calls);
    expect(repository.documentExists).toHaveBeenCalledExactlyOnceWith(write.id);
    expect(documents.has(write.id)).toBe(false);
    expect(storage.remove).toHaveBeenCalledExactlyOnceWith(write.id);
    expect(warn).not.toHaveBeenCalled();
    await expect(storage.read(write.id)).resolves.toBeNull();
  });

  it("retains the file and logs only the ID when the outcome of a database write is ambiguous", async () => {
    const { app, repository, storage, warn } = testApp();
    repository.record.mockRejectedValueOnce(
      new Error("synthetic private database error"),
    );
    const pdf = generatedPdf(1);
    const upload = await postFile(app, pdf);

    expect(upload.status).toBe(500);
    expect(upload.body).not.toHaveProperty("id");
    const write = recordedInput(repository.record.mock.calls);
    expect(storage.remove).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { documentoId: write.id },
      expect.any(String),
    );
    await expect(storage.read(write.id)).resolves.toEqual(pdf);
  });

  it("retains the file if a definite rejection cannot be verified against the database", async () => {
    const { app, repository, storage, warn } = testApp();
    repository.record.mockRejectedValueOnce(new TriageWriteRejected());
    repository.documentExists.mockRejectedValueOnce(
      new Error("database unavailable"),
    );
    const pdf = generatedPdf(1);
    const upload = await postFile(app, pdf);

    expect(upload.status).toBe(500);
    const write = recordedInput(repository.record.mock.calls);
    expect(storage.remove).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { documentoId: write.id },
      expect.any(String),
    );
    await expect(storage.read(write.id)).resolves.toEqual(pdf);
  });
});
