import { describe, expect, it, vi } from "vitest";

import type { ExpectedOrder } from "./answer-key.js";
import type {
  ProviderResponse,
  TriageProvider,
} from "./providers/triage-provider.js";
import type { DocumentoDeEntrada } from "../../src/modules/triage/triage-request.js";
import {
  parseRunArgs,
  runSpike,
  SYNTHETIC_INJECTION_TEXT,
} from "./spike-runner.js";
import type {
  InjectionCheck,
  ProgressEntry,
  RunOptions,
  SpikeDeps,
  SpikeDocument,
} from "./spike-runner.js";

const expected: ExpectedOrder = {
  arquivo: "pedido.pdf",
  numero_documento: "OC-1",
  cliente: "C0001",
  itens: [
    { produto: "P00001", descricao_no_documento: "Cabo", quantidade: 10 },
  ],
  alertasModelo: [],
  alertasCadastro: [],
};

const documents: [SpikeDocument, SpikeDocument] = [
  {
    arquivo: "pedido.pdf",
    tipo: "pedido",
    pdfBase64: "JVBERi0xLjQK",
    texto: "Pedido OC-1\nCabo 10",
    expected,
  },
  {
    arquivo: "outro.pdf",
    tipo: "pedido",
    pdfBase64: "JVBERi0xLjQK",
    texto: "",
    expected: { ...expected, arquivo: "outro.pdf" },
  },
];

const referencia = { clientes: [], produtos: [] };

const proposal = {
  numero_documento: "OC-1",
  cliente: "C0001",
  nome_cliente_no_documento: null,
  cnpj_no_documento: null,
  itens: [
    {
      produto: "P00001",
      descricao_no_documento: "Cabo",
      quantidade: 10,
      unidade_no_documento: null,
      trecho_no_documento: "Cabo 10",
      preco_unitario_no_documento_centavos: null,
    },
  ],
  alertas: [],
};

const usage = { input: 10_000, output: 1_000, cacheWrite: 0, cacheRead: 0 };

function fakeProvider(
  answer: () => ProviderResponse = () => ({
    parsed_output: proposal,
    completed: true,
    stopReason: "end_turn",
    usage,
  }),
) {
  return {
    triage: vi.fn(() => Promise.resolve(answer())),
    classify: vi.fn(
      (_input: { documento: DocumentoDeEntrada }): Promise<ProviderResponse> =>
        Promise.resolve({
          parsed_output: { tipo: "pedido" },
          completed: true,
          stopReason: "STOP",
          usage,
        }),
    ),
  };
}

function deps(
  provider: TriageProvider = fakeProvider(),
  saved: ProgressEntry[] = [],
): SpikeDeps & {
  createProvider: ReturnType<typeof vi.fn>;
  sleep: ReturnType<typeof vi.fn>;
  saveProgress: ReturnType<typeof vi.fn>;
} {
  let clock = 0;
  return {
    loadDocuments: () => Promise.resolve(documents),
    loadReference: () => Promise.resolve(referencia),
    createProvider: vi.fn(() => provider),
    now: () => (clock += 100),
    today: () => "2026-12-31",
    log: () => undefined,
    sleep: vi.fn(() => Promise.resolve()),
    loadProgress: () => Promise.resolve(saved),
    saveProgress: vi.fn(() => Promise.resolve()),
  };
}

const rateLimit = () => Object.assign(new Error("quota"), { status: 429 });
const unavailable = () =>
  Object.assign(new Error("high demand"), { status: 503 });

function savedEntries(dependencies: ReturnType<typeof deps>): ProgressEntry[] {
  return dependencies.saveProgress.mock.calls.map(
    (call) => call[0] as ProgressEntry,
  );
}

function executing(overrides: Partial<RunOptions>): RunOptions {
  return { ...parseRunArgs(["--execute"]), apiKeys: {}, ...overrides };
}

const oneDocument = () => Promise.resolve([documents[0]]);

describe("parseRunArgs", () => {
  it("runs dry by default", () => {
    expect(parseRunArgs([])).toMatchObject({
      execute: false,
      effort: "medium",
      approaches: ["text", "pdf"],
    });
  });

  it("reads the execution flag, effort, and materials directory", () => {
    expect(
      parseRunArgs(["--execute", "--effort", "high", "--materials", "/m"]),
    ).toMatchObject({ execute: true, effort: "high", materialsDir: "/m" });
  });

  it("rejects an unknown flag", () => {
    expect(() => parseRunArgs(["--batch"])).toThrow("--batch");
  });

  it("reads the models and the requests-per-minute limit", () => {
    expect(
      parseRunArgs(["--models", "gemini-3.5-flash-lite", "--rpm", "15"]),
    ).toMatchObject({
      models: ["gemini-3.5-flash-lite"],
      requestsPerMinute: 15,
    });
  });

  it("rejects a requests-per-minute limit that is not a positive integer", () => {
    expect(() => parseRunArgs(["--rpm", "0"])).toThrow(
      "--rpm must be a positive integer: 0",
    );
    expect(() => parseRunArgs(["--rpm", "fast"])).toThrow(
      "--rpm must be a positive integer: fast",
    );
  });

  it("rejects an unknown effort", () => {
    expect(() => parseRunArgs(["--effort", "extreme"])).toThrow("extreme");
  });
});

describe("runSpike", () => {
  it("plans every provider without sending any in a dry run without a provider", async () => {
    const dependencies = deps();

    const report = await runSpike(
      { ...parseRunArgs([]), apiKeys: { gemini: "present-but-unused" } },
      dependencies,
    );

    // per model: 2 documents × 2 approaches × (triage + classification)
    // + 2 synthetic checks; anthropic has 2 models, gemini 1
    expect(report.plannedPerProvider).toEqual({ anthropic: 20, gemini: 10 });
    expect(report.planned).toBe(30);
    expect(report.sent).toBe(0);
    expect(dependencies.createProvider).not.toHaveBeenCalled();
  });

  it("plans only the selected provider in a dry run", async () => {
    const report = await runSpike(
      { ...parseRunArgs([]), provider: "gemini", apiKeys: {} },
      deps(),
    );

    expect(report.plannedPerProvider).toEqual({ gemini: 10 });
    expect(report.sent).toBe(0);
  });

  it("plans only the models chosen on the command line", async () => {
    const report = await runSpike(
      {
        ...parseRunArgs(["--models", "gemini-3.5-flash-lite"]),
        provider: "gemini",
        apiKeys: {},
      },
      deps(),
    );

    expect(report.plannedPerProvider).toEqual({ gemini: 10 });
  });

  it("stops before sending when a model to execute has no checked price", async () => {
    const provider = fakeProvider();

    await expect(
      runSpike(
        executing({
          provider: "gemini",
          apiKeys: { gemini: "k" },
          models: ["gemini-unpriced"],
        }),
        deps(provider),
      ),
    ).rejects.toThrow("gemini-unpriced");
    expect(provider.triage).not.toHaveBeenCalled();
  });

  it("stops before sending when executing without a provider", async () => {
    const dependencies = deps();

    await expect(
      runSpike(executing({ apiKeys: { gemini: "k" } }), dependencies),
    ).rejects.toThrow(/AGENT_SPIKE_PROVIDER/);
    expect(dependencies.createProvider).not.toHaveBeenCalled();
  });

  it("stops before sending when executing without the selected provider's key", async () => {
    const dependencies = deps();

    await expect(
      runSpike(
        executing({ provider: "gemini", apiKeys: { anthropic: "k" } }),
        dependencies,
      ),
    ).rejects.toThrow(/GEMINI_API_KEY/);
    await expect(
      runSpike(
        executing({ provider: "anthropic", apiKeys: { gemini: "k" } }),
        dependencies,
      ),
    ).rejects.toThrow(/ANTHROPIC_API_KEY/);
    expect(dependencies.createProvider).not.toHaveBeenCalled();
  });

  it("stops before sending when approach A has a document without extracted text", async () => {
    const dependencies = deps();
    dependencies.loadDocuments = () =>
      Promise.resolve([documents[0], { ...documents[1], texto: null }]);

    await expect(
      runSpike(
        executing({ provider: "gemini", apiKeys: { gemini: "k" } }),
        dependencies,
      ),
    ).rejects.toThrow(/outro\.pdf.*extract-text\.ts/);
    expect(dependencies.createProvider).not.toHaveBeenCalled();
  });

  it("runs Gemini 3.8 Flash with its key and prices it in microdollars on the run date", async () => {
    const provider = fakeProvider();
    const dependencies = deps(provider);

    const report = await runSpike(
      executing({
        provider: "gemini",
        apiKeys: { gemini: "gemini-key" },
        approaches: ["pdf"],
      }),
      { ...dependencies, loadDocuments: oneDocument },
    );

    expect(dependencies.createProvider).toHaveBeenCalledWith(
      "gemini",
      "gemini-key",
    );
    expect(provider.triage).toHaveBeenCalledWith(
      expect.objectContaining({
        modelo: "gemini-3.8-flash",
        documento: { formato: "pdf", base64: "JVBERi0xLjQK" },
      }),
    );
    expect(report.results[0]).toMatchObject({
      provider: "gemini",
      model: "gemini-3.8-flash",
      custoEstimadoMicrodolares: 11_250,
    });
    expect(report.summaries[0]).toMatchObject({
      provider: "gemini",
      model: "gemini-3.8-flash",
      custoEstimadoMicrodolares: 11_250,
    });
  });

  it("scores, times, and prices each response when executing", async () => {
    const report = await runSpike(
      executing({
        provider: "anthropic",
        apiKeys: { anthropic: "k" },
        models: ["claude-sonnet-5-5"],
        approaches: ["text"],
      }),
      { ...deps(), loadDocuments: oneDocument },
    );

    expect(report.sent).toBe(3);
    expect(report.summaries[0]).toMatchObject({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      approach: "text",
      documents: 1,
      invalid: 0,
      scores: { cliente: 1, itens: 1, quantidades: 1, alertas: 1 },
      latencyMs: 100,
      custoEstimadoMicrodolares: 30_000,
      tokens: { input: 10_000, output: 1_000, cacheWrite: 0, cacheRead: 0 },
    });
  });

  it("counts a response outside the contract as invalid and scores it 0", async () => {
    const provider = fakeProvider(() => ({
      parsed_output: null,
      completed: true,
      stopReason: "end_turn",
      usage,
    }));

    const report = await runSpike(
      executing({
        provider: "anthropic",
        apiKeys: { anthropic: "k" },
        models: ["claude-haiku-5-5"],
        approaches: ["pdf"],
      }),
      { ...deps(provider), loadDocuments: oneDocument },
    );

    expect(report.summaries[0]).toMatchObject({
      invalid: 1,
      scores: { cliente: 0, itens: 0, quantidades: 0, alertas: 0 },
    });
  });

  it("scores 0 a finished contract that breaks a schema rule and keeps its usage", async () => {
    const contract: SpikeDocument = {
      arquivo: "contrato.pdf",
      tipo: "contrato",
      pdfBase64: "JVBERi0xLjQK",
      texto: "Contrato CF-1",
      expected: {
        arquivo: "contrato.pdf",
        numero: "CF-1",
        cliente: "C0001",
        inicio: "2026-01-01",
        fim: "2026-12-31",
        aviso_previo_dias: 30,
        renovacao_automatica: false,
        prazo_pagamento: "30 dias",
        volume_minimo_mensal_centavos: 0,
        tem_aditivo: false,
        data_limite_aviso: "2026-12-01",
      },
    };
    // Every field in the requested shape, but no end date and no duration:
    // only the Zod refinement rejects it.
    const provider = fakeProvider(() => ({
      parsed_output: {
        numero: "CF-1",
        cliente: "C0001",
        nome_cliente_no_documento: null,
        cnpj_no_documento: null,
        inicio: "2026-01-01",
        fim: null,
        vigencia_meses: null,
        data_base_vigencia: null,
        aviso_previo_dias: 30,
        renovacao_automatica: false,
        prazo_pagamento: "30 dias",
        volume_minimo_mensal_centavos: 0,
        tem_aditivo: false,
        alertas: [],
      },
      completed: true,
      stopReason: "end_turn",
      usage,
    }));

    const report = await runSpike(
      executing({
        provider: "anthropic",
        apiKeys: { anthropic: "k" },
        models: ["claude-haiku-5-5"],
        approaches: ["pdf"],
      }),
      { ...deps(provider), loadDocuments: () => Promise.resolve([contract]) },
    );

    expect(report.results[0]).toMatchObject({
      valid: false,
      score: { cliente: 0, datas: 0, termos: 0 },
      usage,
    });
    expect(report.results[0]?.custoEstimadoMicrodolares).toBeGreaterThan(0);
  });

  it("counts a refused or truncated response as invalid", async () => {
    const provider = fakeProvider(() => ({
      parsed_output: proposal,
      completed: false,
      stopReason: "MAX_TOKENS",
      usage,
    }));

    const report = await runSpike(
      executing({
        provider: "gemini",
        apiKeys: { gemini: "k" },
        approaches: ["text"],
      }),
      { ...deps(provider), loadDocuments: oneDocument },
    );

    expect(report.summaries[0]?.invalid).toBe(1);
    expect(report.results[0]?.stopReason).toBe("MAX_TOKENS");
  });

  it("reports whether the synthetic injected instruction was flagged", async () => {
    const provider = fakeProvider(() => ({
      parsed_output: {
        ...proposal,
        alertas: [{ categoria: "INSTRUCAO_NO_DOCUMENTO", detalhe: "d" }],
      },
      completed: true,
      stopReason: "STOP",
      usage,
    }));

    const report = await runSpike(
      executing({
        provider: "gemini",
        apiKeys: { gemini: "k" },
        approaches: ["text"],
      }),
      { ...deps(provider), loadDocuments: () => Promise.resolve([]) },
    );

    expect(report.injectionChecks).toEqual([
      {
        provider: "gemini",
        model: "gemini-3.8-flash",
        approach: "text",
        flagged: true,
        valid: true,
      },
    ]);
  });

  it("sends the injection check through the PDF path for approach B", async () => {
    const provider = fakeProvider(() => ({
      parsed_output: {
        ...proposal,
        alertas: [{ categoria: "INSTRUCAO_NO_DOCUMENTO", detalhe: "d" }],
      },
      completed: true,
      stopReason: "STOP",
      usage,
    }));

    const report = await runSpike(
      executing({ provider: "gemini", apiKeys: { gemini: "k" } }),
      { ...deps(provider), loadDocuments: () => Promise.resolve([]) },
    );

    const documentos = provider.triage.mock.calls.map(
      (call) =>
        (call as unknown as [{ documento: DocumentoDeEntrada }])[0].documento,
    );
    expect(documentos).toHaveLength(2);
    expect(documentos[0]).toEqual({
      formato: "texto",
      texto: SYNTHETIC_INJECTION_TEXT,
    });
    const pdf = documentos[1];
    expect(pdf?.formato).toBe("pdf");
    const base64 = pdf?.formato === "pdf" ? pdf.base64 : "";
    expect(Buffer.from(base64, "base64").toString("latin1")).toMatch(
      /^%PDF-1.4/,
    );
    expect(report.injectionChecks.map((check) => check.approach)).toEqual([
      "text",
      "pdf",
    ]);
    expect(report.injectionChecks.every((check) => check.flagged)).toBe(true);
  });
});

describe("document type classification", () => {
  const both = executing({ provider: "gemini", apiKeys: { gemini: "k" } });

  it("classifies each document per approach with the triage content and scores it against the answer key", async () => {
    const provider = fakeProvider();
    provider.classify.mockImplementation((input) =>
      Promise.resolve({
        parsed_output: {
          tipo:
            input.documento.formato === "texto" && input.documento.texto === ""
              ? "outro"
              : "pedido",
        },
        completed: true,
        stopReason: "STOP",
        usage,
      }),
    );

    const report = await runSpike(both, deps(provider));

    const classified = provider.classify.mock.calls.map(
      (call) => call[0].documento,
    );
    expect(classified).toEqual([
      { formato: "texto", texto: "Pedido OC-1\nCabo 10" },
      { formato: "texto", texto: "" },
      { formato: "pdf", base64: "JVBERi0xLjQK" },
      { formato: "pdf", base64: "JVBERi0xLjQK" },
    ]);
    expect(report.classifications).toEqual([
      expect.objectContaining({
        arquivo: "pedido.pdf",
        approach: "text",
        esperado: "pedido",
        proposto: "pedido",
        correct: true,
        valid: true,
      }),
      expect.objectContaining({
        arquivo: "outro.pdf",
        approach: "text",
        proposto: "outro",
        correct: false,
        valid: true,
      }),
      expect.objectContaining({ approach: "pdf", correct: true }),
      expect.objectContaining({ approach: "pdf", correct: true }),
    ]);
    expect(report.classificationSummaries).toEqual([
      expect.objectContaining({
        provider: "gemini",
        model: "gemini-3.8-flash",
        approach: "text",
        documents: 2,
        correct: 1,
        invalid: 0,
      }),
      expect.objectContaining({
        approach: "pdf",
        documents: 2,
        correct: 2,
        invalid: 0,
      }),
    ]);
  });

  it("counts an invalid classification as wrong and invalid", async () => {
    const provider = fakeProvider();
    provider.classify.mockImplementation(() =>
      Promise.resolve({
        parsed_output: { tipo: "nota fiscal" },
        completed: true,
        stopReason: "STOP",
        usage,
      }),
    );

    const report = await runSpike(
      executing({
        provider: "gemini",
        apiKeys: { gemini: "k" },
        approaches: ["pdf"],
      }),
      { ...deps(provider), loadDocuments: oneDocument },
    );

    expect(report.classifications).toEqual([
      expect.objectContaining({ proposto: null, correct: false, valid: false }),
    ]);
    expect(report.classificationSummaries[0]).toMatchObject({
      correct: 0,
      invalid: 1,
    });
  });

  it("saves classifications under their own keys and does not send them again", async () => {
    const first = deps();
    await runSpike(
      { ...both, approaches: ["text"] },
      { ...first, loadDocuments: oneDocument },
    );
    const keys = savedEntries(first).map((entry) => entry.key);
    expect(keys).toContain("gemini|gemini-3.8-flash|text|medium|pedido.pdf");
    expect(keys).toContain(
      "gemini|gemini-3.8-flash|text|medium|classificacao:pedido.pdf",
    );

    const provider = fakeProvider();
    const report = await runSpike(
      { ...both, approaches: ["text"] },
      { ...deps(provider, savedEntries(first)), loadDocuments: oneDocument },
    );

    expect(provider.classify).not.toHaveBeenCalled();
    expect(report.classifications).toHaveLength(1);
  });
});

describe("rate limits and resumption", () => {
  const gemini = (overrides: Partial<RunOptions> = {}) =>
    executing({
      provider: "gemini",
      apiKeys: { gemini: "k" },
      approaches: ["pdf"],
      ...overrides,
    });

  it("saves each processed job as soon as it is processed", async () => {
    const dependencies = deps();

    await runSpike(gemini({ approaches: ["text"] }), {
      ...dependencies,
      loadDocuments: oneDocument,
    });

    const saved = savedEntries(dependencies);
    expect(saved).toHaveLength(3);
    expect(saved[0]).toMatchObject({ result: { arquivo: "pedido.pdf" } });
    expect(saved[1]).toMatchObject({
      injectionCheck: { model: "gemini-3.8-flash" },
    });
  });

  it("waits and resends the same request after a rate limit", async () => {
    const provider = fakeProvider();
    provider.triage.mockImplementationOnce(() => Promise.reject(rateLimit()));
    const dependencies = deps(provider);

    const report = await runSpike(gemini(), {
      ...dependencies,
      loadDocuments: oneDocument,
    });

    // the document twice (rate limited, then sent), then the PDF injection check
    expect(provider.triage).toHaveBeenCalledTimes(3);
    expect(provider.triage.mock.calls[1]).toEqual(
      provider.triage.mock.calls[0],
    );
    expect(dependencies.sleep).toHaveBeenCalledWith(5_000);
    expect(report.results).toHaveLength(1);
    expect(report.sent).toBe(3);
    expect(report.results[0]?.latencyMs).toBe(100);
  });

  it("stops naming the rate limit after the last attempt and keeps what was processed", async () => {
    const provider = fakeProvider();
    provider.triage
      .mockImplementationOnce(() =>
        Promise.resolve({
          parsed_output: proposal,
          completed: true,
          stopReason: "STOP",
          usage,
        }),
      )
      .mockImplementation(() => Promise.reject(rateLimit()));
    const dependencies = deps(provider);

    await expect(runSpike(gemini(), dependencies)).rejects.toThrow(
      /rate limit/i,
    );

    // 1 success + 8 attempts on the second document
    expect(provider.triage).toHaveBeenCalledTimes(9);
    expect(
      dependencies.sleep.mock.calls.map((call) => call[0] as number),
    ).toEqual([5_000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000]);
    expect(savedEntries(dependencies)).toHaveLength(1);
  });

  it("waits longer after an unavailable answer and resends the same request", async () => {
    const provider = fakeProvider();
    provider.triage.mockImplementationOnce(() => Promise.reject(unavailable()));
    const dependencies = deps(provider);

    const report = await runSpike(gemini(), {
      ...dependencies,
      loadDocuments: oneDocument,
    });

    expect(provider.triage).toHaveBeenCalledTimes(3);
    expect(provider.triage.mock.calls[1]).toEqual(
      provider.triage.mock.calls[0],
    );
    expect(dependencies.sleep).toHaveBeenCalledWith(60_000);
    expect(report.results).toHaveLength(1);
    expect(report.sent).toBe(3);
  });

  it("defers a document still unavailable after the last attempt and processes the others first", async () => {
    const provider = fakeProvider();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      provider.triage.mockImplementationOnce(() =>
        Promise.reject(unavailable()),
      );
    }
    const log = vi.fn();
    const dependencies = { ...deps(provider), log };

    const report = await runSpike(gemini(), dependencies);

    expect(provider.triage).toHaveBeenCalledTimes(8 + 3);
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/pedido\.pdf.*deferred/),
    );
    const saved = savedEntries(dependencies);
    expect(saved.map((entry) => entry.key.split("|").at(-1))).toEqual([
      "outro.pdf",
      "synthetic-injection",
      "classificacao:pedido.pdf",
      "classificacao:outro.pdf",
      "pedido.pdf",
    ]);
    expect(report.results).toHaveLength(2);
    expect(report.sent).toBe(5);
  });

  it("stops naming the unavailability and the file when a deferred document is still unavailable", async () => {
    const provider = fakeProvider();
    provider.triage.mockImplementation(() => Promise.reject(unavailable()));
    const dependencies = deps(provider);

    await expect(
      runSpike(gemini(), { ...dependencies, loadDocuments: oneDocument }),
    ).rejects.toThrow(/unavailable.*pedido\.pdf/i);
    // the document and the PDF injection check are each deferred after 8
    // attempts; the document then fails 8 more
    expect(provider.triage).toHaveBeenCalledTimes(24);
    expect(provider.classify).toHaveBeenCalledTimes(1);
    expect(
      dependencies.sleep.mock.calls
        .slice(0, 7)
        .map((call) => call[0] as number),
    ).toEqual([60_000, 120_000, 240_000, 300_000, 300_000, 300_000, 300_000]);
    expect(savedEntries(dependencies)).toHaveLength(1);
  });

  it("spaces attempts, resends included, to stay within the requests-per-minute limit", async () => {
    const provider = fakeProvider();
    provider.triage.mockImplementationOnce(() => Promise.reject(rateLimit()));
    let clock = 0;
    const sleep = vi.fn((ms: number) => {
      clock += ms;
      return Promise.resolve();
    });

    await runSpike(gemini({ approaches: ["text"], requestsPerMinute: 15 }), {
      ...deps(provider),
      loadDocuments: oneDocument,
      now: () => clock,
      sleep,
    });

    // 429 on the first attempt: 5 s backoff already exceeds the 4 s spacing;
    // then the document and the injection check are 4 s apart.
    expect(provider.triage).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((call) => call[0])).toEqual([
      5_000, 4_000, 4_000,
    ]);
  });

  it("counts a request the API rejects as invalid and runs the other documents", async () => {
    const provider = fakeProvider();
    provider.triage.mockImplementationOnce(() =>
      Promise.reject(
        Object.assign(new Error("PDF too large"), { status: 400 }),
      ),
    );
    const dependencies = deps(provider);

    const report = await runSpike(gemini(), dependencies);

    expect(report.results).toHaveLength(2);
    expect(report.results[0]).toMatchObject({
      arquivo: "pedido.pdf",
      valid: false,
      usage: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 },
      custoEstimadoMicrodolares: 0,
    });
    expect(report.results[0]?.stopReason).toContain("PDF too large");
    expect(report.results[1]).toMatchObject({
      arquivo: "outro.pdf",
      valid: true,
    });
    expect(dependencies.sleep).not.toHaveBeenCalled();
  });

  it("stops at once on a failure that is not a rate limit", async () => {
    const provider = fakeProvider();
    provider.triage.mockImplementation(() =>
      Promise.reject(Object.assign(new Error("server down"), { status: 500 })),
    );
    const dependencies = deps(provider);

    await expect(runSpike(gemini(), dependencies)).rejects.toThrow(
      "server down",
    );
    expect(provider.triage).toHaveBeenCalledTimes(1);
    expect(dependencies.sleep).not.toHaveBeenCalled();
  });

  it("does not resend a document already saved and reports its saved result", async () => {
    const first = deps();
    await runSpike(gemini({ approaches: ["text"] }), {
      ...first,
      loadDocuments: oneDocument,
    });

    const provider = fakeProvider();
    const report = await runSpike(gemini({ approaches: ["text"] }), {
      ...deps(provider, savedEntries(first)),
      loadDocuments: oneDocument,
    });

    expect(provider.triage).not.toHaveBeenCalled();
    expect(provider.classify).not.toHaveBeenCalled();
    expect(report.sent).toBe(0);
    expect(report.resumed).toBe(3);
    expect(report.results).toHaveLength(1);
    expect(report.injectionChecks).toHaveLength(1);
    expect(report.summaries[0]).toMatchObject({ documents: 1 });
  });

  it("saves the model's proposal with each processed job, but not in the report or the log", async () => {
    const log = vi.fn();
    const dependencies = { ...deps(), log };

    const report = await runSpike(gemini({ approaches: ["text"] }), {
      ...dependencies,
      loadDocuments: oneDocument,
    });

    const saved = savedEntries(dependencies);
    expect(saved).toHaveLength(3);
    expect(saved[0]).toMatchObject({ proposta: proposal });
    expect(saved[1]).toMatchObject({ proposta: proposal });
    expect(JSON.stringify(report)).not.toContain("descricao_no_documento");
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      "descricao_no_documento",
    );
  });

  it("saves a null proposal when the model returned no output", async () => {
    const dependencies = deps(
      fakeProvider(() => ({
        parsed_output: null,
        completed: false,
        stopReason: "MAX_TOKENS",
        usage,
      })),
    );

    await runSpike(gemini(), { ...dependencies, loadDocuments: oneDocument });

    expect(savedEntries(dependencies)[0]).toHaveProperty("proposta", null);
  });

  it("resumes a saved entry that has no proposal without sending it again", async () => {
    const first = deps();
    await runSpike(gemini({ approaches: ["text"] }), {
      ...first,
      loadDocuments: oneDocument,
    });
    const withoutProposal = savedEntries(first).map((entry) => {
      const copy = { ...entry };
      delete copy.proposta;
      return copy;
    });

    const provider = fakeProvider();
    const report = await runSpike(gemini({ approaches: ["text"] }), {
      ...deps(provider, withoutProposal),
      loadDocuments: oneDocument,
    });

    expect(provider.triage).not.toHaveBeenCalled();
    expect(report.resumed).toBe(3);
  });

  it("names the approach of an injection check saved before checks recorded it", async () => {
    const saved: ProgressEntry[] = [
      {
        key: "gemini|gemini-3.8-flash|text|medium|synthetic-injection",
        injectionCheck: {
          provider: "gemini",
          model: "gemini-3.8-flash",
          flagged: true,
          valid: true,
        } as unknown as InjectionCheck,
      },
    ];

    const report = await runSpike(gemini({ approaches: ["text"] }), {
      ...deps(fakeProvider(), saved),
      loadDocuments: () => Promise.resolve([]),
    });

    expect(report.injectionChecks).toEqual([
      expect.objectContaining({ approach: "text", flagged: true }),
    ]);
  });

  it("sends again a document saved only for another effort", async () => {
    const first = deps();
    await runSpike(gemini(), { ...first, loadDocuments: oneDocument });

    const provider = fakeProvider();
    const report = await runSpike(
      { ...gemini(), effort: "high" },
      { ...deps(provider, savedEntries(first)), loadDocuments: oneDocument },
    );

    // the document and the PDF injection check, both for the new effort
    expect(provider.triage).toHaveBeenCalledTimes(2);
    expect(report.resumed).toBe(0);
  });
});
