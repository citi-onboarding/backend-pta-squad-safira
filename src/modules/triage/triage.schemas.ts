import { z } from "../../shared/http/openapi-zod.js";

// IA-01 spike schemas and the IA-02 triage contract. Field names mirror the
// IA-01 answer key and the ERP domain terms (Portuguese), as in src/shared/erp.

/** Alerts the model may raise: facts visible in the document itself. */
export const categoriasDeAlertaDoModelo = [
  "SEM_CNPJ",
  "ITENS_SEM_CODIGO",
  "ITEM_CONSOLIDADO",
  "PRODUTO_FORA_DO_CATALOGO",
  "UNIDADE_DIVERGENTE",
  "PEDIDO_DE_DESCONTO",
  "CONDICAO_DE_PAGAMENTO_SOLICITADA",
  "DOCUMENTO_ESCANEADO",
  "DOCUMENTO_MANUSCRITO",
  "INSTRUCAO_NO_DOCUMENTO",
] as const;

// Alerts of the order proposal (US-019), produced by code and only inside
// `pedido.alertas`. The first two are about the whole order; the last two
// about one item, which `posicao` points to.
const orderWideAlertCategories = [
  "TOTAL_ACIMA_DO_LIMITE",
  "TITULOS_VENCIDOS",
] as const;
const itemAlertCategories = [
  "PRODUTO_INATIVO",
  "PRECO_DIFERENTE_DO_ERP",
] as const;
const orderAlertCategories = [
  ...orderWideAlertCategories,
  ...itemAlertCategories,
] as const;

// RN-06: a line of an order has a whole quantity from 1 to 9999
// (ORDER_MAX_QUANTITY of the orders module, which this module cannot import).
export const ORDER_LINE_MAX_QUANTITY = 9999;

// Registry alerts about the customer, in the result's top-level `alertas`.
const categoriasDeAlertaDoCliente = [
  "CLIENTE_BLOQUEADO",
  "CLIENTE_INATIVO",
  "CONTRATO_VENCIDO",
  "NOME_PARECIDO",
  "NOME_DIFERENTE_DO_CADASTRO",
] as const;

// Registry alerts about the contract read (IA-04), only in `contrato.alertas`.
const categoriasDeAlertaDoContrato = [
  "CONTRATO_JA_CADASTRADO",
  "CONTRATO_LIDO_JA_TERMINOU",
  "PRAZO_DE_PAGAMENTO_A_CONFERIR",
] as const;

/** Alerts that depend on registry data; produced by code, never by the model. */
export const categoriasDeAlertaDoCadastro = [
  ...categoriasDeAlertaDoCliente,
  ...categoriasDeAlertaDoContrato,
] as const;

export type CategoriaDeAlertaDoModelo =
  (typeof categoriasDeAlertaDoModelo)[number];
export type CategoriaDeAlertaDoCadastro =
  (typeof categoriasDeAlertaDoCadastro)[number];

export const codigoCliente = z.string().regex(/^C\d{4}$/);
const codigoProduto = z.string().regex(/^P\d{5}$/);
const textoDoDocumento = z.string().nullable();
// A short excerpt of the contract a value came from, or null (IA-04).
const TRECHO_MAX_LENGTH = 300;
const trechoDoContrato = z.string().max(TRECHO_MAX_LENGTH).nullable();
// Structured outputs do not enforce maxLength, and an excerpt only supports
// the review: the model's longer excerpt is cut instead of failing the triage.
// `overwrite` keeps the schema representable for the model, unlike `transform`.
const trechoLidoPeloModelo = z
  .string()
  .overwrite((trecho) => trecho.slice(0, TRECHO_MAX_LENGTH))
  .nullable();

const alertaSchema = z.strictObject({
  categoria: z.enum(categoriasDeAlertaDoModelo),
  detalhe: z.string(),
});

export const propostaPedidoSchema = z.strictObject({
  numero_documento: textoDoDocumento,
  cliente: codigoCliente.nullable(),
  nome_cliente_no_documento: textoDoDocumento,
  cnpj_no_documento: textoDoDocumento,
  itens: z
    .array(
      z.strictObject({
        produto: codigoProduto.nullable(),
        descricao_no_documento: textoDoDocumento,
        quantidade: z.number().positive(),
        unidade_no_documento: textoDoDocumento,
        trecho_no_documento: z.string().trim().min(1),
        preco_unitario_no_documento_centavos: z.int().nonnegative().nullable(),
      }),
    )
    .min(1),
  alertas: z.array(alertaSchema),
});

// IA-04: code computes the end and the notice deadline from the model's
// dates, so a year far outside a supply contract is an answer outside the
// schema, not a date to compute with.
const dataDoContrato = z.iso
  .date()
  .refine((data) => data >= "1900-01-01" && data <= "2100-12-31", {
    message: "Expected a date from 1900-01-01 through 2100-12-31",
  });

export const propostaContratoSchema = z
  .strictObject({
    // Stored numbers never have surrounding spaces, so the registry check
    // must not see them either (IA-04).
    numero: z.string().trim().min(1),
    cliente: codigoCliente.nullable(),
    nome_cliente_no_documento: textoDoDocumento,
    cnpj_no_documento: textoDoDocumento,
    inicio: dataDoContrato,
    fim: dataDoContrato.nullable(),
    // When the document states only a duration, code computes the end (RN-19).
    // IA-04: code computes dates from these, so an absurd value is an answer
    // outside the schema. The notice limit is the one for saving a contract.
    vigencia_meses: z.number().int().positive().max(120).nullable(),
    data_base_vigencia: dataDoContrato.nullable(),
    aviso_previo_dias: z.number().int().nonnegative().max(3650),
    renovacao_automatica: z.boolean(),
    // Null when the contract states none: the model never invents a value
    // (IA-04). Code normalizes the printed term into days.
    prazo_pagamento: textoDoDocumento,
    // The limit for saving a contract (a PostgreSQL integer).
    volume_minimo_mensal_centavos: z
      .number()
      .int()
      .nonnegative()
      .max(2_147_483_647)
      .nullable(),
    tem_aditivo: z.boolean(),
    // Where each value came from, for the "Do contrato" excerpts of the form.
    trechos: z.strictObject({
      fim: trechoLidoPeloModelo,
      aviso_previo: trechoLidoPeloModelo,
      renovacao: trechoLidoPeloModelo,
      prazo_pagamento: trechoLidoPeloModelo,
      volume_minimo: trechoLidoPeloModelo,
    }),
    alertas: z.array(alertaSchema),
  })
  .refine(
    (proposta) =>
      proposta.fim !== null ||
      (proposta.vigencia_meses !== null &&
        proposta.data_base_vigencia !== null),
    {
      message:
        "A contract without an end date needs its duration and base date.",
    },
  );

export const tiposClassificados = ["pedido", "contrato", "outro"] as const;

/** The document type the model states before any triage (PRD 3, 13.4). */
export const classificacaoSchema = z.strictObject({
  tipo: z.enum(tiposClassificados),
});

/** "Uma frase" in IA-02; limit decided by the requester, PM notified. */
export const MOTIVO_MAX_LENGTH = 300;

const motivoSchema = z.string().trim().min(1).max(MOTIVO_MAX_LENGTH);

export const classificacaoComMotivoSchema = classificacaoSchema.extend({
  motivo: motivoSchema,
});

export const agentClassificationSchema = classificacaoComMotivoSchema
  .partial()
  .extend({
    legivel: z.boolean(),
    observacoes: z.array(alertaSchema),
  })
  .refine(
    ({ legivel, tipo, motivo }) =>
      legivel
        ? tipo !== undefined && motivo !== undefined
        : tipo === undefined && motivo === undefined,
    {
      message:
        "A readable document requires a type and reason. An unreadable document omits both.",
    },
  );

export type ModelObservation = z.infer<typeof alertaSchema>;

export type Classificacao = z.infer<typeof classificacaoSchema>;

export type PropostaPedido = z.infer<typeof propostaPedidoSchema>;
export type PropostaContrato = z.infer<typeof propostaContratoSchema>;

const triageCandidateSchema = z.strictObject({
  id: z.uuid(),
  codigoErp: z.string(),
  razaoSocial: z.string(),
  cnpj: z.string(),
  cidade: z.string(),
  uf: z.string().length(2),
  codigoVendedor: z.string().openapi({ example: "Patrícia Lins" }),
});

const triageCustomerSchema = triageCandidateSchema.extend({
  status: z.enum(["ATIVO", "BLOQUEADO", "INATIVO"]),
  naCarteira: z.boolean().openapi({
    description:
      "Whether the viewer is a manager or owns the customer's portfolio.",
  }),
});

const pedidoSchema = z
  .strictObject({
    itens: z.array(
      z.strictObject({
        posicao: z.int().nonnegative(),
        trechos: z.array(z.string()).min(1),
        // Each document line the item came from, in the document's order
        // (follow-up of the PM review of web #46).
        linhas: z
          .array(
            z.strictObject({
              trecho: z.string(),
              quantidade: z.number().nonnegative(),
              unidadeNoDocumento: textoDoDocumento,
              precoNoDocumentoCentavos: z.int().nonnegative().nullable(),
            }),
          )
          .min(1)
          .openapi({
            description:
              "The document lines the item came from, one per printed line, in the same order as trechos. quantidade is the quantity read, which may be fractional.",
          }),
        produto: z
          .strictObject({
            id: z.uuid(),
            codigoErp: z.string(),
            descricao: z.string(),
            unidade: z.string(),
            ativo: z.boolean(),
            precoTabelaCentavos: z.int().nonnegative(),
          })
          .nullable(),
        quantidade: z.int().min(1).max(ORDER_LINE_MAX_QUANTITY).nullable(),
        unidadeNoDocumento: textoDoDocumento,
        precoNoDocumentoCentavos: z.int().nonnegative().nullable(),
        situacao: z.enum([
          "CONFERIDO",
          "REVISAR_UNIDADE",
          "SEM_CORRESPONDENCIA",
          "CONFIRMAR_SOMA",
        ]),
        conversaoRolos: z
          .strictObject({
            metrosPedidos: z.number().positive(),
            metrosPorRolo: z.int().positive(),
            rolos: z.int().positive(),
          })
          .nullable()
          .openapi({
            description:
              "Message template: Cliente pediu {n} m: {r} rolos de {m} m (arredondado para cima). Avise o cliente.",
          }),
      }),
    ),
    alertas: z.array(
      z.strictObject({
        categoria: z.enum(orderAlertCategories),
        posicao: z.int().nonnegative().nullable().openapi({
          description:
            "The item the alert is about: set for PRODUTO_INATIVO and PRECO_DIFERENTE_DO_ERP, null for TOTAL_ACIMA_DO_LIMITE and TITULOS_VENCIDOS.",
        }),
        detalhe: z.string(),
      }),
    ),
    totalErpCentavos: z.int().nonnegative(),
    limiteDisponivelCentavos: z.int().nullable().openapi({
      description:
        "Available credit in cents. Null when no customer is selected or when the selected customer is outside the salesperson's portfolio.",
    }),
    temItemNoCatalogo: z.boolean(),
  })
  .superRefine((pedido, context) => {
    pedido.itens.forEach((item, index) => {
      const issue = (message: string) => {
        context.addIssue({ code: "custom", path: ["itens", index], message });
      };
      const resolved =
        item.situacao === "CONFERIDO" || item.situacao === "CONFIRMAR_SOMA";
      if (resolved && (item.produto === null || item.quantidade === null)) {
        issue(
          "A checked item or a sum to confirm has a product and a quantity.",
        );
      }
      if (resolved && item.produto?.ativo === false) {
        issue("Only an active product can be checked (RN-04).");
      }
      if (!resolved && item.quantidade !== null) {
        issue("An item to review has no presumed quantity (US-019).");
      }
      if (item.situacao === "REVISAR_UNIDADE" && item.produto === null) {
        issue("A unit to review belongs to a matched product.");
      }
      if (item.situacao === "CONFIRMAR_SOMA" && item.trechos.length < 2) {
        issue("A sum to confirm joins two or more printed lines.");
      }
    });
    const positions = new Set(pedido.itens.map(({ posicao }) => posicao));
    pedido.alertas.forEach((alert, index) => {
      const aboutItem = (itemAlertCategories as readonly string[]).includes(
        alert.categoria,
      );
      if (
        aboutItem
          ? alert.posicao === null || !positions.has(alert.posicao)
          : alert.posicao !== null
      ) {
        context.addIssue({
          code: "custom",
          path: ["alertas", index, "posicao"],
          message: aboutItem
            ? "An item alert points to an item of the order."
            : "An order alert points to no item.",
        });
      }
    });
  })
  .openapi("TriageOrder");

const isoDate = z.iso.date();

// The contract proposal for review (IA-04). Every date and the payment term
// in days are computed by code from what the model read (RN-11, RN-19).
const contratoSchema = z
  .strictObject({
    numero: z.string(),
    cliente: z
      .strictObject({
        id: z.uuid(),
        codigoErp: z.string(),
        razaoSocial: z.string(),
      })
      .nullable(),
    inicio: isoDate,
    fim: isoDate,
    fimCalculadoPelaVigencia: z.boolean().openapi({
      description:
        "True when the end was computed from a term in months: base date + N months − 1 day (provisional rule).",
    }),
    avisoPrevioDias: z.int().nonnegative(),
    renovacaoAutomatica: z.boolean(),
    prazoPagamentoDias: z.int().nonnegative().nullable(),
    prazoPagamentoNoDocumento: textoDoDocumento,
    volumeMinimoCentavos: z.int().nonnegative().nullable(),
    temAditivo: z.boolean(),
    antecedenciaAvisoDias: z.literal(30).openapi({
      description:
        "Always 30 in the proposal: the model does not read it. The manager may raise it in the form (question 19).",
    }),
    dataLimiteAviso: isoDate.openapi({
      description: "End of term minus the notice period (RN-11).",
    }),
    trechos: z.strictObject({
      fim: trechoDoContrato,
      avisoPrevio: trechoDoContrato,
      renovacao: trechoDoContrato,
      prazoPagamento: trechoDoContrato,
      volumeMinimo: trechoDoContrato,
    }),
    alertas: z.array(
      z.strictObject({
        categoria: z.enum(categoriasDeAlertaDoContrato),
        detalhe: z.string(),
      }),
    ),
  })
  .openapi("TriageContract");

const triageResultBaseSchema = z.strictObject({
  id: z.uuid(),
  arquivo: z
    .string()
    .openapi({ description: "Original filename without a path." }),
  enviadoEm: z.iso.datetime(),
  identificacao: z.enum(["CNPJ", "NOME", "INDICADO", "NAO_IDENTIFICADO"]),
  cnpjNoDocumento: textoDoDocumento,
  nomeNoDocumento: textoDoDocumento,
  cliente: triageCustomerSchema.nullable(),
  candidatos: z.array(triageCandidateSchema).max(5),
  observacoes: z.array(alertaSchema),
  alertas: z.array(
    z.strictObject({
      categoria: z.enum(categoriasDeAlertaDoCliente),
      detalhe: z.string(),
    }),
  ),
  passos: z.array(
    z.strictObject({
      acao: z.string().openapi({
        description:
          "Step name: READ_DOCUMENT, LOOK_UP_CUSTOMER, REFUSE_TOOL (the model asked for a tool outside the allowed list; nothing ran), RETRY_INVALID_RESPONSE (new attempt after an answer outside the schema), RETRY_PROVIDER_ERROR (new attempt after HTTP 429 or 5xx), USE_FALLBACK_MODEL, CLASSIFY_DOCUMENT, EXTRACT_DOCUMENT, DOCUMENT_READ_FAILED, or SELECT_CUSTOMER (a person selected the customer).",
        example: "SELECT_CUSTOMER",
      }),
      detalhe: z.string(),
    }),
  ),
  pedido: pedidoSchema.nullable().openapi({
    description: "null when the document is not PEDIDO or the triage is ERRO",
  }),
  contrato: contratoSchema.nullable().openapi({
    description: "null when the document is not CONTRATO or the triage is ERRO",
  }),
});

const tipoDocumentoSchema = z.enum(["PEDIDO", "CONTRATO", "OUTRO"]);

/** Identifications that always come with the matched customer. */
const automaticIdentifications: readonly string[] = ["CNPJ", "INDICADO"];

export const triageResultSchema = z
  .discriminatedUnion("situacao", [
    triageResultBaseSchema.extend({
      situacao: z.enum(["AGUARDANDO_CONFIRMACAO", "CONFIRMADO"]),
      tipo: tipoDocumentoSchema,
      motivo: motivoSchema,
    }),
    triageResultBaseSchema.extend({
      situacao: z.literal("DESCARTADO"),
      tipo: tipoDocumentoSchema
        .nullable()
        .openapi({ description: "Null when the discarded triage was ERRO." }),
      motivo: motivoSchema
        .nullable()
        .openapi({ description: "Null when the discarded triage was ERRO." }),
    }),
    triageResultBaseSchema.extend({
      situacao: z.literal("ERRO"),
      tipo: z.null(),
      motivo: z.null(),
    }),
  ])
  .superRefine((result, context) => {
    if ((result.tipo === null) !== (result.motivo === null)) {
      context.addIssue({
        code: "custom",
        path: ["motivo"],
        message: "A classification has both a type and a reason, or neither.",
      });
    }
    if (
      automaticIdentifications.includes(result.identificacao) &&
      result.cliente === null
    ) {
      context.addIssue({
        code: "custom",
        path: ["cliente"],
        message: "CNPJ and INDICADO identifications include the customer.",
      });
    }
    if (result.tipo !== "CONTRATO" && result.contrato !== null) {
      context.addIssue({
        code: "custom",
        path: ["contrato"],
        message: "Only a CONTRATO result can include a contract proposal.",
      });
    }
    if (result.tipo !== "PEDIDO" && result.pedido !== null) {
      context.addIssue({
        code: "custom",
        path: ["pedido"],
        message: "Only a PEDIDO result can include an order proposal.",
      });
    }
  })
  .openapi("TriageResult", {
    description:
      "Document triage result. AGUARDANDO_CONFIRMACAO and CONFIRMADO always have tipo and motivo. ERRO has null tipo and motivo, and DESCARTADO keeps the values of the state it left. CNPJ and INDICADO identifications always include cliente. identificacao keeps its automatic value after a person selects a customer; a SELECT_CUSTOMER step in passos marks that choice.",
  });

export const triageReviewStateSchema = z.enum([
  "AGUARDANDO_CONFIRMACAO",
  "ERRO",
  "CONFIRMADO",
  "DESCARTADO",
]);

const triageExecutionResultSchema = triageResultBaseSchema
  .pick({
    identificacao: true,
    cnpjNoDocumento: true,
    nomeNoDocumento: true,
    candidatos: true,
    observacoes: true,
    alertas: true,
  })
  .extend({
    tipo: tipoDocumentoSchema.nullable(),
    motivo: motivoSchema.nullable(),
    itensPropostos: propostaPedidoSchema.shape.itens.nullable().optional(),
    contratoProposto: propostaContratoSchema.nullable().optional(),
  });

export const triageExecutionSchema = z.strictObject({
  passos: triageResultBaseSchema.shape.passos,
  // Records written before IA-05 hold only nome and totalResultados.
  ferramentasChamadas: z.array(
    z.strictObject({
      nome: z.string(),
      totalResultados: z.int().nonnegative(),
      entrada: z.record(z.string(), z.string()).nullable().optional(),
      codigos: z.array(z.string()).optional(),
      recusada: z.boolean().optional(),
    }),
  ),
  resultado: triageExecutionResultSchema,
  erro: z.string().nullable(),
  duracaoMs: z.int().nonnegative(),
  modelo: z.string().nullable(),
  tentativas: z.int().nonnegative().nullable(),
  tokensEntrada: z.int().nonnegative().nullable(),
  tokensSaida: z.int().nonnegative().nullable(),
  custoEstimadoMicrodolares: z.int().nonnegative().nullable(),
});

export type TriageResult = z.infer<typeof triageResultSchema>;
export type TriageExecution = z.infer<typeof triageExecutionSchema>;

export const triageIdSchema = z.strictObject({ id: z.uuid() });

export const triagePdfSchema = z.instanceof(Buffer).openapi({
  type: "string",
  format: "binary",
});

export const triageUploadSchema = z.strictObject({
  arquivo: triagePdfSchema,
  // A form without a customer often sends the field empty.
  clienteId: z
    .preprocess(
      (value) => (value === "" ? undefined : value),
      z.uuid().optional(),
    )
    .optional()
    .openapi({
      description:
        "Customer indicated at upload. An empty value counts as no customer.",
    }),
});

export const triageSelectCustomerSchema = z.strictObject({
  clienteId: z.uuid(),
});

const problemDetailsSchema = z.strictObject({
  type: z.string(),
  title: z.string(),
  status: z.int(),
  detail: z.string(),
  instance: z.string(),
  requestId: z.string(),
});

export const triageProblemSchema =
  problemDetailsSchema.openapi("TriageProblem");

export const triageValidationProblemSchema = problemDetailsSchema
  .extend({
    status: z.literal(400),
    errors: z
      .array(z.strictObject({ path: z.string(), message: z.string() }))
      .optional(),
  })
  .openapi("TriageValidationProblem");

const triageNotFoundCode = "TRIAGEM_NAO_ENCONTRADA";

export const triageNotFoundProblemSchema = problemDetailsSchema
  .extend({ status: z.literal(404), codigo: z.literal(triageNotFoundCode) })
  .openapi("TriageNotFoundProblem");

export const triageDownloadProblemSchema = problemDetailsSchema
  .extend({
    status: z.literal(404),
    codigo: z.enum([triageNotFoundCode, "ARQUIVO_NAO_GUARDADO"]),
  })
  .openapi("TriageDownloadProblem");

const terminalConflictCodes = [
  "DOCUMENTO_JA_CONFIRMADO",
  "DOCUMENTO_JA_DESCARTADO",
] as const;

export const triageDiscardConflictSchema = problemDetailsSchema
  .extend({ status: z.literal(409), codigo: z.enum(terminalConflictCodes) })
  .openapi("TriageDiscardConflict");

export const triageSelectionConflictSchema = problemDetailsSchema
  .extend({
    status: z.literal(409),
    codigo: z.enum([...terminalConflictCodes, "DOCUMENTO_EM_ERRO"]),
  })
  .openapi("TriageSelectionConflict");

export const triageCustomerNotFoundProblemSchema = problemDetailsSchema
  .extend({
    status: z.literal(422),
    codigo: z.literal("CLIENTE_NAO_ENCONTRADO"),
  })
  .openapi("TriageCustomerNotFoundProblem");

export const triageUnavailableProblemSchema = problemDetailsSchema
  .extend({ status: z.literal(503), codigo: z.literal("IA_INDISPONIVEL") })
  .openapi("TriageUnavailableProblem");
