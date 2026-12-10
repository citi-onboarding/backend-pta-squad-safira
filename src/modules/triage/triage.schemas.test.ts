import { describe, expect, it } from "vitest";

import { allowedTools } from "./allowed-tools.js";
import {
  categoriasDeAlertaDoCadastro,
  categoriasDeAlertaDoModelo,
  classificacaoComMotivoSchema,
  classificacaoSchema,
  propostaContratoSchema,
  propostaPedidoSchema,
  triageExecutionSchema,
  triageResultSchema,
} from "./triage.schemas.js";

const pedidoValido = {
  numero_documento: "OC-1",
  cliente: "C0103",
  nome_cliente_no_documento: "Comercial Exemplo",
  cnpj_no_documento: "60.941.423/0001-38",
  itens: [
    {
      produto: "P00004",
      descricao_no_documento: "Cabo flexível 6mm² 750V",
      quantidade: 30,
      unidade_no_documento: "RL",
      trecho_no_documento: "30 RL Cabo flexível 6mm² 750V",
      preco_unitario_no_documento_centavos: null,
    },
  ],
  alertas: [],
};

const contratoValido = {
  numero: "CF-2025-014",
  cliente: "C0032",
  nome_cliente_no_documento: "Construtora Exemplo",
  cnpj_no_documento: null,
  inicio: "2025-12-01",
  fim: "2026-11-30",
  vigencia_meses: null,
  data_base_vigencia: null,
  aviso_previo_dias: 30,
  renovacao_automatica: false,
  prazo_pagamento: "30/60/90 dias",
  volume_minimo_mensal_centavos: 4_000_000,
  tem_aditivo: false,
  alertas: [],
};

function withItem(item: Record<string, unknown>) {
  return {
    ...pedidoValido,
    itens: [{ ...pedidoValido.itens[0], ...item }],
  };
}

describe("order proposal contract", () => {
  it("accepts a valid order proposal", () => {
    expect(propostaPedidoSchema.parse(pedidoValido)).toEqual(pedidoValido);
  });

  it("accepts a product that is not in the catalog", () => {
    const proposta = withItem({ produto: null, quantidade: 200 });

    expect(propostaPedidoSchema.parse(proposta).itens[0]?.produto).toBeNull();
  });

  it.each([0, 28_990, null])("preserves the printed price %s", (price) => {
    const proposal = withItem({ preco_unitario_no_documento_centavos: price });

    expect(propostaPedidoSchema.parse(proposal)).toEqual(proposal);
  });

  it.each([-1, 1.5, "28990", undefined])(
    "rejects a negative, fractional, nonnumeric, or missing printed price (%s)",
    (price) => {
      expect(
        propostaPedidoSchema.safeParse(
          withItem({ preco_unitario_no_documento_centavos: price }),
        ).success,
      ).toBe(false);
    },
  );

  it.each([null, undefined, "", "   "])(
    "requires a source line (%j)",
    (excerpt) => {
      expect(
        propostaPedidoSchema.safeParse(
          withItem({ trecho_no_documento: excerpt }),
        ).success,
      ).toBe(false);
    },
  );

  it("accepts nulls for fields the document does not show", () => {
    const proposta = {
      ...withItem({ unidade_no_documento: null }),
      numero_documento: null,
      cliente: null,
      nome_cliente_no_documento: null,
      cnpj_no_documento: null,
    };

    expect(propostaPedidoSchema.safeParse(proposta).success).toBe(true);
  });

  it.each([0, -3, Number.NaN])("rejects quantity %s", (quantidade) => {
    expect(
      propostaPedidoSchema.safeParse(withItem({ quantidade })).success,
    ).toBe(false);
  });

  it("rejects a quantity that is not a number", () => {
    expect(
      propostaPedidoSchema.safeParse(withItem({ quantidade: "30" })).success,
    ).toBe(false);
  });

  it.each(["C103", "c0103", "C01030", "X0103"])(
    "rejects customer code %s",
    (cliente) => {
      expect(
        propostaPedidoSchema.safeParse({ ...pedidoValido, cliente }).success,
      ).toBe(false);
    },
  );

  it.each(["P0004", "P000040", "Q00004"])(
    "rejects product code %s",
    (produto) => {
      expect(
        propostaPedidoSchema.safeParse(withItem({ produto })).success,
      ).toBe(false);
    },
  );

  it("rejects an order without items", () => {
    expect(
      propostaPedidoSchema.safeParse({ ...pedidoValido, itens: [] }).success,
    ).toBe(false);
  });

  it("rejects unknown fields", () => {
    expect(
      propostaPedidoSchema.safeParse({ ...pedidoValido, aprovado: true })
        .success,
    ).toBe(false);
  });
});

describe("order lookup arguments", () => {
  it("accepts a product search term and requires it to be nonempty", () => {
    const schema = allowedTools.buscar_produto.arguments;

    expect(schema.parse({ termo: "Cabo flexível" })).toEqual({
      termo: "Cabo flexível",
    });
    expect(schema.safeParse({ termo: "   " }).success).toBe(false);
    expect(schema.safeParse({}).success).toBe(false);
  });

  it.each([
    "situacao_do_cliente",
    "consultar_credito",
    "consultar_titulos_vencidos",
  ] as const)("requires a valid ERP customer code for %s", (tool) => {
    const schema = allowedTools[tool].arguments;

    expect(schema.parse({ cliente: "C9001" })).toEqual({ cliente: "C9001" });
    for (const cliente of ["C901", "c9001", "C90001", "X9001"]) {
      expect(schema.safeParse({ cliente }).success).toBe(false);
    }
    expect(schema.safeParse({}).success).toBe(false);
  });
});

describe("contract proposal contract", () => {
  it("accepts a valid contract proposal", () => {
    expect(propostaContratoSchema.parse(contratoValido)).toEqual(
      contratoValido,
    );
  });

  it("rejects non-integer cents", () => {
    expect(
      propostaContratoSchema.safeParse({
        ...contratoValido,
        volume_minimo_mensal_centavos: 40_000.5,
      }).success,
    ).toBe(false);
  });

  it.each(["30/11/2026", "2026-02-30", "2026-13-01"])(
    "rejects date %s",
    (fim) => {
      expect(
        propostaContratoSchema.safeParse({ ...contratoValido, fim }).success,
      ).toBe(false);
    },
  );

  it("accepts a term stated only as a duration", () => {
    const proposta = {
      ...contratoValido,
      fim: null,
      vigencia_meses: 12,
      data_base_vigencia: "2025-12-10",
    };

    expect(propostaContratoSchema.safeParse(proposta).success).toBe(true);
  });

  it.each([
    ["no duration", { vigencia_meses: null, data_base_vigencia: "2025-12-10" }],
    ["no base date", { vigencia_meses: 12, data_base_vigencia: null }],
  ])("rejects a contract without an end date and with %s", (_label, fields) => {
    expect(
      propostaContratoSchema.safeParse({
        ...contratoValido,
        fim: null,
        ...fields,
      }).success,
    ).toBe(false);
  });

  it.each([0, 1.5])("rejects a duration of %s months", (vigencia_meses) => {
    expect(
      propostaContratoSchema.safeParse({
        ...contratoValido,
        fim: null,
        vigencia_meses,
        data_base_vigencia: "2025-12-10",
      }).success,
    ).toBe(false);
  });

  it("rejects a notice deadline sent by the model", () => {
    expect(
      propostaContratoSchema.safeParse({
        ...contratoValido,
        data_limite_aviso: "2026-10-31",
      }).success,
    ).toBe(false);
  });
});

describe("alert categories", () => {
  it("accepts a document-derived alert with a detail", () => {
    const proposta = {
      ...pedidoValido,
      alertas: [{ categoria: "SEM_CNPJ", detalhe: "No CNPJ in the header." }],
    };

    expect(propostaPedidoSchema.safeParse(proposta).success).toBe(true);
  });

  it.each(categoriasDeAlertaDoCadastro)(
    "rejects the registry-derived alert %s from the model",
    (categoria) => {
      const proposta = {
        ...contratoValido,
        alertas: [{ categoria, detalhe: "From the registry." }],
      };

      expect(propostaContratoSchema.safeParse(proposta).success).toBe(false);
    },
  );

  it("keeps model and registry categories disjoint", () => {
    const modelo = new Set<string>(categoriasDeAlertaDoModelo);

    expect(categoriasDeAlertaDoModelo).toContain("INSTRUCAO_NO_DOCUMENTO");
    expect(categoriasDeAlertaDoCadastro.filter((c) => modelo.has(c))).toEqual(
      [],
    );
  });
});

describe("classificacaoSchema", () => {
  it("accepts pedido, contrato, and outro and rejects any other type or field", () => {
    for (const tipo of ["pedido", "contrato", "outro"]) {
      expect(classificacaoSchema.parse({ tipo })).toEqual({ tipo });
    }
    expect(classificacaoSchema.safeParse({ tipo: "nota fiscal" }).success).toBe(
      false,
    );
    expect(
      classificacaoSchema.safeParse({ tipo: "pedido", cliente: "C0001" })
        .success,
    ).toBe(false);
  });
});

describe("production classification contract", () => {
  it.each(["pedido", "contrato", "outro"])(
    "accepts a reason for %s",
    (tipo) => {
      const classification = { tipo, motivo: "O cabeçalho identifica o tipo." };

      expect(classificacaoComMotivoSchema.parse(classification)).toEqual(
        classification,
      );
    },
  );

  it("accepts a reason of exactly 300 characters and rejects a longer one", () => {
    expect(
      classificacaoComMotivoSchema.safeParse({
        tipo: "pedido",
        motivo: "a".repeat(300),
      }).success,
    ).toBe(true);
    expect(
      classificacaoComMotivoSchema.safeParse({
        tipo: "pedido",
        motivo: "a".repeat(301),
      }).success,
    ).toBe(false);
  });

  it.each([undefined, null, "", "   "])(
    "rejects an absent or blank reason (%s)",
    (motivo) => {
      expect(
        classificacaoComMotivoSchema.safeParse({
          tipo: "pedido",
          motivo,
        }).success,
      ).toBe(false);
    },
  );
});

const candidate = {
  id: "20000000-0000-4000-8000-000000000001",
  codigoErp: "C0103",
  razaoSocial: "Comercial Exemplo",
  cnpj: "60941423000138",
  cidade: "Recife",
  uf: "PE",
  codigoVendedor: "Patrícia Lins",
};

const classifiedResult = {
  id: "10000000-0000-4000-8000-000000000001",
  arquivo: "purchase-order.pdf",
  enviadoEm: "2026-12-07T13:00:00.000Z",
  situacao: "AGUARDANDO_CONFIRMACAO",
  tipo: "PEDIDO",
  motivo: "Há uma lista de produtos e quantidades.",
  identificacao: "CNPJ",
  cnpjNoDocumento: "60.941.423/0001-38",
  nomeNoDocumento: "Comercial Exemplo",
  cliente: { ...candidate, status: "INATIVO", naCarteira: false },
  candidatos: [],
  observacoes: [
    { categoria: "INSTRUCAO_NO_DOCUMENTO", detalhe: "Solicita aprovação." },
  ],
  alertas: [{ categoria: "CLIENTE_INATIVO", detalhe: "Cadastro inativo." }],
  passos: [{ acao: "classification", detalhe: "Classificado como pedido." }],
  pedido: null,
  contrato: null,
};

const unreadResult = {
  ...classifiedResult,
  situacao: "ERRO",
  tipo: null,
  motivo: null,
  identificacao: "NAO_IDENTIFICADO",
  cnpjNoDocumento: null,
  nomeNoDocumento: null,
  cliente: null,
  observacoes: [],
  alertas: [],
};

const reviewItem = {
  posicao: 1,
  trechos: ["250 m Cabo flexível 2,5 mm²"],
  produto: {
    id: "30000000-0000-4000-8000-000000000001",
    codigoErp: "P9001",
    descricao: "Cabo flexível 2,5 mm² 100 m",
    unidade: "rolo",
    ativo: true,
    precoTabelaCentavos: 28_990,
  },
  quantidade: null,
  unidadeNoDocumento: "m",
  precoNoDocumentoCentavos: null,
  situacao: "REVISAR_UNIDADE",
  conversaoRolos: { metrosPedidos: 250, metrosPorRolo: 100, rolos: 3 },
};

const reviewOrder = {
  itens: [reviewItem],
  alertas: [],
  totalErpCentavos: 0,
  limiteDisponivelCentavos: null,
  temItemNoCatalogo: true,
};

describe("triage review result contract", () => {
  it("preserves the classified result, including the viewer's portfolio flag", () => {
    expect(triageResultSchema.parse(classifiedResult)).toEqual(
      classifiedResult,
    );
  });

  it("accepts candidates without selecting a customer", () => {
    const result = {
      ...classifiedResult,
      identificacao: "NOME",
      cnpjNoDocumento: null,
      cliente: null,
      candidatos: [candidate],
      alertas: [],
    };

    expect(triageResultSchema.parse(result)).toEqual(result);
  });

  it("accepts unread and subsequently discarded results with null classification", () => {
    const schema = triageResultSchema;
    expect(schema.parse(unreadResult)).toEqual(unreadResult);
    expect(
      schema.safeParse({ ...unreadResult, situacao: "DESCARTADO" }).success,
    ).toBe(true);
  });

  it("keeps a valid OUTRO classification distinct from an unread result", () => {
    const result = {
      ...unreadResult,
      situacao: "AGUARDANDO_CONFIRMACAO",
      tipo: "OUTRO",
      motivo: "O documento é uma nota fiscal.",
    };

    expect(triageResultSchema.parse(result)).toEqual(result);
  });

  it.each([
    { tipo: "OUTRO" },
    { motivo: "Há uma lista de produtos." },
    { erro: "Não foi possível ler este arquivo" },
  ])("rejects unexpected classification data in ERRO (%j)", (fields) => {
    expect(
      triageResultSchema.safeParse({
        ...unreadResult,
        ...fields,
      }).success,
    ).toBe(false);
  });

  it("rejects mixing model observations with registry alerts", () => {
    const schema = triageResultSchema;

    expect(
      schema.safeParse({
        ...classifiedResult,
        observacoes: classifiedResult.alertas,
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({
        ...classifiedResult,
        alertas: classifiedResult.observacoes,
      }).success,
    ).toBe(false);
  });

  it.each(["AGUARDANDO_CONFIRMACAO", "CONFIRMADO"])(
    "requires a type and a reason in %s",
    (situacao) => {
      const result = { ...classifiedResult, situacao };

      expect(triageResultSchema.parse(result)).toEqual(result);
      for (const fields of [
        { tipo: null },
        { motivo: null },
        { tipo: null, motivo: null },
      ]) {
        expect(
          triageResultSchema.safeParse({ ...result, ...fields }).success,
        ).toBe(false);
      }
    },
  );

  it("keeps the classification of a pending triage after discard", () => {
    const result = { ...classifiedResult, situacao: "DESCARTADO" };

    expect(triageResultSchema.parse(result)).toEqual(result);
  });

  it.each([{ tipo: null }, { motivo: null }])(
    "rejects a discarded result with only part of a classification (%j)",
    (fields) => {
      expect(
        triageResultSchema.safeParse({
          ...classifiedResult,
          situacao: "DESCARTADO",
          ...fields,
        }).success,
      ).toBe(false);
    },
  );

  it("rejects a reason longer than 300 characters", () => {
    expect(
      triageResultSchema.safeParse({
        ...classifiedResult,
        motivo: "a".repeat(301),
      }).success,
    ).toBe(false);
  });

  it.each(["CNPJ", "INDICADO"])(
    "requires a customer when identification is %s",
    (identificacao) => {
      expect(
        triageResultSchema.safeParse({
          ...classifiedResult,
          identificacao,
          cliente: null,
        }).success,
      ).toBe(false);
    },
  );

  it.each(["NOME", "NAO_IDENTIFICADO"])(
    "keeps %s identification after a person selects a customer",
    (identificacao) => {
      const result = { ...classifiedResult, identificacao, alertas: [] };

      expect(triageResultSchema.parse(result)).toEqual(result);
    },
  );

  it("keeps the contract proposal null", () => {
    expect(
      triageResultSchema.safeParse({ ...classifiedResult, contrato: {} })
        .success,
    ).toBe(false);
  });

  it("accepts an order review with a roll conversion and no selected customer", () => {
    const result = {
      ...unreadResult,
      situacao: "AGUARDANDO_CONFIRMACAO",
      tipo: "PEDIDO",
      motivo: classifiedResult.motivo,
      pedido: reviewOrder,
    };

    expect(triageResultSchema.parse(result)).toEqual(result);
  });

  it.each(["CONFERIDO", "SEM_CORRESPONDENCIA", "CONFIRMAR_SOMA"])(
    "accepts the item status %s without a roll conversion",
    (situacao) => {
      const hasMatch = situacao !== "SEM_CORRESPONDENCIA";
      const result = {
        ...classifiedResult,
        pedido: {
          ...reviewOrder,
          itens: [
            {
              ...reviewItem,
              situacao,
              conversaoRolos: null,
              produto: hasMatch ? reviewItem.produto : null,
              quantidade: hasMatch ? 3 : null,
              trechos:
                situacao === "CONFIRMAR_SOMA"
                  ? ["1 RL Cabo flexível", "2 RL Cabo flexível"]
                  : reviewItem.trechos,
            },
          ],
          totalErpCentavos: hasMatch ? 86_970 : 0,
          limiteDisponivelCentavos: -100,
          temItemNoCatalogo: hasMatch,
        },
      };

      expect(triageResultSchema.parse(result)).toEqual(result);
    },
  );

  it.each([
    ["TOTAL_ACIMA_DO_LIMITE", null],
    ["TITULOS_VENCIDOS", null],
    ["PRODUTO_INATIVO", 1],
    ["PRECO_DIFERENTE_DO_ERP", 1],
  ])(
    "accepts %s only as an order alert, with posicao %s",
    (categoria, posicao) => {
      const alertas = [{ categoria, posicao, detalhe: "Alerta do cadastro." }];

      expect(categoriasDeAlertaDoCadastro).not.toContain(categoria);
      expect(
        triageResultSchema.safeParse({
          ...classifiedResult,
          pedido: { ...reviewOrder, alertas },
        }).success,
      ).toBe(true);
      expect(
        triageResultSchema.safeParse({
          ...classifiedResult,
          alertas: [{ categoria, detalhe: "Alerta do cadastro." }],
        }).success,
      ).toBe(false);
      expect(
        propostaPedidoSchema.safeParse({ ...pedidoValido, alertas }).success,
      ).toBe(false);
    },
  );

  it.each([
    ["TOTAL_ACIMA_DO_LIMITE", 1],
    ["TITULOS_VENCIDOS", 1],
    ["PRODUTO_INATIVO", null],
    ["PRECO_DIFERENTE_DO_ERP", null],
    ["PRODUTO_INATIVO", 9],
  ])(
    "rejects %s with posicao %s: item alerts point to an item of the order, order alerts to none",
    (categoria, posicao) => {
      expect(
        triageResultSchema.safeParse({
          ...classifiedResult,
          pedido: {
            ...reviewOrder,
            alertas: [{ categoria, posicao, detalhe: "Alerta do cadastro." }],
          },
        }).success,
      ).toBe(false);
    },
  );

  const resolvedItem = {
    ...reviewItem,
    situacao: "CONFERIDO",
    quantidade: 3,
    conversaoRolos: null,
  };

  it.each([
    ["a zero quantity", { ...resolvedItem, quantidade: 0 }],
    ["a negative quantity", { ...resolvedItem, quantidade: -3 }],
    ["a fractional quantity", { ...resolvedItem, quantidade: 2.5 }],
    ["a quantity above 9999", { ...resolvedItem, quantidade: 10_000 }],
    ["a checked item without a product", { ...resolvedItem, produto: null }],
    [
      "a checked item without a quantity",
      { ...resolvedItem, quantidade: null },
    ],
    [
      "a checked item with an inactive product",
      {
        ...resolvedItem,
        produto: { ...resolvedItem.produto, ativo: false },
      },
    ],
    ["an item without source lines", { ...resolvedItem, trechos: [] }],
    [
      "a sum to confirm with one line",
      { ...resolvedItem, situacao: "CONFIRMAR_SOMA" },
    ],
    [
      "an item without a match that keeps a quantity",
      {
        ...resolvedItem,
        situacao: "SEM_CORRESPONDENCIA",
        produto: null,
      },
    ],
    [
      "a unit to review that keeps a quantity",
      { ...reviewItem, quantidade: 250 },
    ],
    ["a unit to review without a product", { ...reviewItem, produto: null }],
  ])("rejects %s (RN-06, US-019)", (_case, item) => {
    expect(
      triageResultSchema.safeParse({
        ...classifiedResult,
        pedido: { ...reviewOrder, itens: [item] },
      }).success,
    ).toBe(false);
  });

  it("accepts an inactive product without a match and a sum of two lines", () => {
    const pedido = {
      ...reviewOrder,
      itens: [
        {
          ...resolvedItem,
          posicao: 1,
          situacao: "SEM_CORRESPONDENCIA",
          produto: { ...resolvedItem.produto, ativo: false },
          quantidade: null,
        },
        {
          ...resolvedItem,
          posicao: 2,
          situacao: "CONFIRMAR_SOMA",
          trechos: ["4 UN P9100", "6 UN P9100"],
          quantidade: 10,
        },
      ],
    };

    expect(
      triageResultSchema.safeParse({ ...classifiedResult, pedido }).success,
    ).toBe(true);
  });

  it.each([
    { ...classifiedResult, tipo: "CONTRATO" },
    { ...classifiedResult, tipo: "OUTRO" },
    unreadResult,
  ])(
    "requires a null order when type is $tipo and state is $situacao",
    (result) => {
      expect(triageResultSchema.safeParse(result).success).toBe(true);
      expect(
        triageResultSchema.safeParse({ ...result, pedido: reviewOrder })
          .success,
      ).toBe(false);
    },
  );

  it("rejects invalid order review fields", () => {
    const invalidOrders = [
      { ...reviewOrder, temItemNoCatalogo: undefined },
      { ...reviewOrder, itens: [{ ...reviewItem, situacao: "OUTRO" }] },
      { ...reviewOrder, alertas: classifiedResult.observacoes },
      {
        ...reviewOrder,
        alertas: [
          { categoria: "CONTRATO_VENCIDO", detalhe: "Contrato vencido." },
        ],
      },
    ];

    for (const pedido of invalidOrders) {
      expect(
        triageResultSchema.safeParse({ ...classifiedResult, pedido }).success,
      ).toBe(false);
    }
  });
});

describe("triage execution result contract", () => {
  const legacyExecution = {
    passos: classifiedResult.passos,
    ferramentasChamadas: [],
    resultado: {
      identificacao: classifiedResult.identificacao,
      cnpjNoDocumento: classifiedResult.cnpjNoDocumento,
      nomeNoDocumento: classifiedResult.nomeNoDocumento,
      candidatos: classifiedResult.candidatos,
      observacoes: classifiedResult.observacoes,
      alertas: classifiedResult.alertas,
      tipo: classifiedResult.tipo,
      motivo: classifiedResult.motivo,
    },
    erro: null,
    duracaoMs: 50,
    // As the columns read for a row written before IA-05.
    modelo: null,
    tentativas: null,
    tokensEntrada: null,
    tokensSaida: null,
    custoEstimadoMicrodolares: null,
  };

  it("preserves existing executions without itensPropostos", () => {
    expect(triageExecutionSchema.parse(legacyExecution)).toEqual(
      legacyExecution,
    );
  });

  it.each([{ itensPropostos: null }, { itensPropostos: pedidoValido.itens }])(
    "accepts itensPropostos as %j",
    ({ itensPropostos }) => {
      const execution = {
        ...legacyExecution,
        resultado: { ...legacyExecution.resultado, itensPropostos },
      };

      expect(triageExecutionSchema.parse(execution)).toEqual(execution);
    },
  );
});

describe("triage execution record contract", () => {
  const execution = {
    passos: [{ acao: "READ_DOCUMENT", detalhe: "Read the submitted PDF." }],
    resultado: {
      tipo: "OUTRO",
      motivo: "Documento de outro tipo.",
      identificacao: "NAO_IDENTIFICADO",
      cnpjNoDocumento: null,
      nomeNoDocumento: null,
      candidatos: [],
      observacoes: [],
      alertas: [],
    },
    erro: null,
    duracaoMs: 12,
  };

  it("reads a record written before IA-05", () => {
    const legacy = {
      ...execution,
      ferramentasChamadas: [
        { nome: "buscar_cliente_por_cnpj", totalResultados: 1 },
      ],
      modelo: null,
      tentativas: null,
      tokensEntrada: null,
      tokensSaida: null,
      custoEstimadoMicrodolares: null,
    };

    expect(triageExecutionSchema.parse(legacy)).toEqual(legacy);
  });

  it("accepts lookups with their input and output summary and refused tools", () => {
    const current = {
      ...execution,
      ferramentasChamadas: [
        {
          nome: "buscar_cliente_por_cnpj",
          entrada: { cnpj: "00.000.000/0001-00" },
          totalResultados: 1,
          codigos: ["C0001"],
          recusada: false,
        },
        {
          nome: "enviar_pedido_ao_erp",
          entrada: null,
          totalResultados: 0,
          codigos: [],
          recusada: true,
        },
      ],
      modelo: "claude-haiku-5-5",
      tentativas: 3,
      tokensEntrada: 82_000,
      tokensSaida: 3_000,
      custoEstimadoMicrodolares: 5_250,
    };

    expect(triageExecutionSchema.parse(current)).toEqual(current);
  });

  it("rejects a negative call count", () => {
    expect(
      triageExecutionSchema.safeParse({
        ...execution,
        ferramentasChamadas: [],
        modelo: null,
        tentativas: -1,
        tokensEntrada: null,
        tokensSaida: null,
        custoEstimadoMicrodolares: null,
      }).success,
    ).toBe(false);
  });
});
