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

const orderAlertCategories = [
  "TOTAL_ACIMA_DO_LIMITE",
  "TITULOS_VENCIDOS",
  "PRODUTO_INATIVO",
  "PRECO_DIFERENTE_DO_ERP",
] as const;

/** Alerts that depend on registry data; produced by code, never by the model. */
export const categoriasDeAlertaDoCadastro = [
  "CLIENTE_BLOQUEADO",
  "CLIENTE_INATIVO",
  "CONTRATO_VENCIDO",
  "NOME_PARECIDO",
  "NOME_DIFERENTE_DO_CADASTRO",
  ...orderAlertCategories,
] as const;

export type CategoriaDeAlertaDoModelo =
  (typeof categoriasDeAlertaDoModelo)[number];
export type CategoriaDeAlertaDoCadastro =
  (typeof categoriasDeAlertaDoCadastro)[number];

const codigoCliente = z.string().regex(/^C\d{4}$/);
const codigoProduto = z.string().regex(/^P\d{5}$/);
const textoDoDocumento = z.string().nullable();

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
        trecho_no_documento: z.string(),
        preco_unitario_no_documento_centavos: z.int().nonnegative().nullable(),
      }),
    )
    .min(1),
  alertas: z.array(alertaSchema),
});

export const propostaContratoSchema = z
  .strictObject({
    numero: z.string(),
    cliente: codigoCliente.nullable(),
    nome_cliente_no_documento: textoDoDocumento,
    cnpj_no_documento: textoDoDocumento,
    inicio: z.iso.date(),
    fim: z.iso.date().nullable(),
    // When the document states only a duration, code computes the end (RN-19).
    vigencia_meses: z.number().int().positive().nullable(),
    data_base_vigencia: z.iso.date().nullable(),
    aviso_previo_dias: z.number().int().nonnegative(),
    renovacao_automatica: z.boolean(),
    prazo_pagamento: z.string(),
    volume_minimo_mensal_centavos: z.number().int().nonnegative(),
    tem_aditivo: z.boolean(),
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

export const customerToolArguments = {
  buscar_cliente_por_cnpj: z.strictObject({ cnpj: z.string().trim().min(1) }),
  buscar_cliente_por_nome: z.strictObject({ nome: z.string().trim().min(1) }),
};

const orderCustomerToolArguments = z.strictObject({ cliente: codigoCliente });

export const orderToolArguments = {
  buscar_produto: z.strictObject({ termo: z.string().trim().min(1) }),
  situacao_do_cliente: orderCustomerToolArguments,
  consultar_credito: orderCustomerToolArguments,
  consultar_titulos_vencidos: orderCustomerToolArguments,
};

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
        trechos: z.array(z.string()),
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
        quantidade: z.number().nullable(),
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
        detalhe: z.string(),
      }),
    ),
    totalErpCentavos: z.int().nonnegative(),
    limiteDisponivelCentavos: z.int().nullable(),
    temItemNoCatalogo: z.boolean(),
  })
  .openapi("TriageOrder");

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
      categoria: z.enum(categoriasDeAlertaDoCadastro),
      detalhe: z.string(),
    }),
  ),
  passos: z.array(
    z.strictObject({
      acao: z.string().openapi({
        description:
          "Step name: READ_DOCUMENT, LOOK_UP_CUSTOMER, CLASSIFY_DOCUMENT, EXTRACT_DOCUMENT, DOCUMENT_READ_FAILED, or SELECT_CUSTOMER (a person selected the customer).",
        example: "SELECT_CUSTOMER",
      }),
      detalhe: z.string(),
    }),
  ),
  pedido: pedidoSchema.nullable().openapi({
    description: "null when the document is not PEDIDO or the triage is ERRO",
  }),
  contrato: z.null(),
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
  });

export const triageExecutionSchema = z.strictObject({
  passos: triageResultBaseSchema.shape.passos,
  ferramentasChamadas: z.array(
    z.strictObject({
      nome: z.string(),
      totalResultados: z.int().nonnegative(),
    }),
  ),
  resultado: triageExecutionResultSchema,
  erro: z.string().nullable(),
  duracaoMs: z.int().nonnegative(),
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
