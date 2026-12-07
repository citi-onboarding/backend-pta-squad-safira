import { z } from "../../shared/http/openapi-zod.js";

// Groundwork for IA-02: not wired to any route yet. Field names mirror the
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

/** Alerts that depend on registry data; produced by code, never by the model. */
export const categoriasDeAlertaDoCadastro = [
  "CLIENTE_BLOQUEADO",
  "CLIENTE_INATIVO",
  "CONTRATO_VENCIDO",
  "NOME_PARECIDO",
  "NOME_DIFERENTE_DO_CADASTRO",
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

export const classificacaoComMotivoSchema = classificacaoSchema.extend({
  motivo: z.string().trim().min(1),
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
  codigoVendedor: z.string(),
});

const triageCustomerSchema = triageCandidateSchema.extend({
  status: z.enum(["ATIVO", "BLOQUEADO", "INATIVO"]),
  naCarteira: z.boolean().openapi({
    description:
      "Whether the viewer is a manager or owns the customer's portfolio.",
  }),
});

const triageResultBaseSchema = z.strictObject({
  id: z.uuid(),
  arquivo: z
    .string()
    .openapi({ description: "Original filename without a path." }),
  enviadoEm: z.iso.datetime(),
  tipo: z.enum(["PEDIDO", "CONTRATO", "OUTRO"]).nullable(),
  motivo: z.string().trim().min(1).nullable(),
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
  passos: z.array(z.strictObject({ acao: z.string(), detalhe: z.string() })),
  pedido: z.null(),
  contrato: z.null(),
});

export const triageResultSchema = z
  .discriminatedUnion("situacao", [
    triageResultBaseSchema.extend({
      situacao: z.enum(["AGUARDANDO_CONFIRMACAO", "CONFIRMADO", "DESCARTADO"]),
    }),
    triageResultBaseSchema.extend({
      situacao: z.literal("ERRO"),
      tipo: z.null(),
      motivo: z.null(),
    }),
  ])
  .openapi("TriageResult", {
    description:
      "Document triage result. A read failure has situacao ERRO and null tipo and motivo.",
  });

export const triageReviewStateSchema = z.enum([
  "AGUARDANDO_CONFIRMACAO",
  "ERRO",
  "CONFIRMADO",
  "DESCARTADO",
]);

const triageExecutionResultSchema = triageResultBaseSchema.pick({
  tipo: true,
  motivo: true,
  identificacao: true,
  cnpjNoDocumento: true,
  nomeNoDocumento: true,
  candidatos: true,
  observacoes: true,
  alertas: true,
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
  clienteId: z.uuid().optional(),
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
