import type { ZodType } from "zod";

import { openApiRegistry } from "../../shared/http/openapi.js";

import {
  triageCustomerNotFoundProblemSchema,
  triageDiscardConflictSchema,
  triageDownloadProblemSchema,
  triageIdSchema,
  triageNotFoundProblemSchema,
  triagePdfSchema,
  triageProblemSchema,
  triageResultSchema,
  triageSelectCustomerSchema,
  triageSelectionConflictSchema,
  triageUnavailableProblemSchema,
  triageUploadSchema,
  triageValidationProblemSchema,
} from "./triage.schemas.js";

function problemResponse(description: string, schema: ZodType) {
  return { description, content: { "application/problem+json": { schema } } };
}

const accessResponses = {
  401: problemResponse("A valid session is required.", triageProblemSchema),
  403: problemResponse(
    "Only users with the VENDEDOR or GERENTE role may access triage.",
    triageProblemSchema,
  ),
};

const documentResponses = {
  400: problemResponse("Invalid document ID.", triageValidationProblemSchema),
  ...accessResponses,
  404: problemResponse(
    "The document does not exist or is not visible to the viewer.",
    triageNotFoundProblemSchema,
  ),
};
const customerNotFound = problemResponse(
  "The referenced customer does not exist.",
  triageCustomerNotFoundProblemSchema,
);

const resultContent = {
  "application/json": { schema: triageResultSchema },
};

const orderReviewExample = triageResultSchema.parse({
  id: "10000000-0000-4000-8000-000000000001",
  arquivo: "pedido-exemplo.pdf",
  enviadoEm: "2026-12-08T13:00:00.000Z",
  situacao: "AGUARDANDO_CONFIRMACAO",
  tipo: "PEDIDO",
  motivo: "O documento lista materiais e quantidades solicitadas.",
  identificacao: "CNPJ",
  cnpjNoDocumento: "11.222.333/0001-81",
  nomeNoDocumento: "Construtora Exemplo Ltda",
  cliente: {
    id: "6a1f3c2e-8b7d-4e5f-9a0b-1c2d3e4f0001",
    codigoErp: "C9001",
    razaoSocial: "Construtora Exemplo Ltda",
    cnpj: "11222333000181",
    cidade: "Recife",
    uf: "PE",
    codigoVendedor: "Patrícia Lins",
    status: "ATIVO",
    naCarteira: true,
  },
  candidatos: [],
  observacoes: [
    {
      categoria: "PEDIDO_DE_DESCONTO",
      detalhe: "O documento pede 5% de desconto.",
    },
  ],
  alertas: [
    {
      categoria: "CONTRATO_VENCIDO",
      detalhe:
        "O contrato do cliente venceu em 30/11/2026. O pedido não pode ser enviado até a renovação do contrato.",
    },
  ],
  passos: [
    {
      acao: "EXTRACT_DOCUMENT",
      detalhe: "Os dados do cliente foram lidos do documento.",
    },
  ],
  pedido: {
    itens: [
      {
        posicao: 1,
        trechos: ["2 UN Disjuntor bipolar 32 A - R$ 45,00/un"],
        linhas: [
          {
            trecho: "2 UN Disjuntor bipolar 32 A - R$ 45,00/un",
            quantidade: 2,
            unidadeNoDocumento: "UN",
            precoNoDocumentoCentavos: 4_500,
          },
        ],
        produto: {
          id: "7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a0002",
          codigoErp: "P9002",
          descricao: "Disjuntor bipolar 32 A",
          unidade: "unidade",
          ativo: true,
          precoTabelaCentavos: 4_750,
        },
        quantidade: 2,
        unidadeNoDocumento: "UN",
        precoNoDocumentoCentavos: 4_500,
        situacao: "CONFERIDO",
        conversaoRolos: null,
      },
      {
        posicao: 2,
        trechos: ["250 m Cabo flexível 2,5 mm²"],
        linhas: [
          {
            trecho: "250 m Cabo flexível 2,5 mm²",
            quantidade: 250,
            unidadeNoDocumento: "m",
            precoNoDocumentoCentavos: null,
          },
        ],
        produto: {
          id: "7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a0001",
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
      },
      {
        posicao: 3,
        trechos: ["6 UN Abraçadeira para eletroduto 40 mm"],
        linhas: [
          {
            trecho: "6 UN Abraçadeira para eletroduto 40 mm",
            quantidade: 6,
            unidadeNoDocumento: "UN",
            precoNoDocumentoCentavos: null,
          },
        ],
        produto: null,
        quantidade: null,
        unidadeNoDocumento: "UN",
        precoNoDocumentoCentavos: null,
        situacao: "SEM_CORRESPONDENCIA",
        conversaoRolos: null,
      },
      {
        posicao: 4,
        trechos: ["4 UN P9100", "6 UN P9100"],
        linhas: [
          {
            trecho: "4 UN P9100",
            quantidade: 4,
            unidadeNoDocumento: "UN",
            precoNoDocumentoCentavos: null,
          },
          {
            trecho: "6 UN P9100",
            quantidade: 6,
            unidadeNoDocumento: "UN",
            precoNoDocumentoCentavos: null,
          },
        ],
        produto: {
          id: "7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a0100",
          codigoErp: "P9100",
          descricao: "Produto 100",
          unidade: "un",
          ativo: true,
          precoTabelaCentavos: 1_000,
        },
        quantidade: 10,
        unidadeNoDocumento: "UN",
        precoNoDocumentoCentavos: null,
        situacao: "CONFIRMAR_SOMA",
        conversaoRolos: null,
      },
      {
        posicao: 6,
        trechos: ["1 UN P9099"],
        linhas: [
          {
            trecho: "1 UN P9099",
            quantidade: 1,
            unidadeNoDocumento: "UN",
            precoNoDocumentoCentavos: null,
          },
        ],
        produto: {
          id: "7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a0099",
          codigoErp: "P9099",
          descricao: "Fora de linha",
          unidade: "un",
          ativo: false,
          precoTabelaCentavos: 100,
        },
        quantidade: null,
        unidadeNoDocumento: "UN",
        precoNoDocumentoCentavos: null,
        situacao: "SEM_CORRESPONDENCIA",
        conversaoRolos: null,
      },
    ],
    alertas: [
      {
        categoria: "TOTAL_ACIMA_DO_LIMITE",
        posicao: null,
        detalhe:
          "O total de R$ 195,00 supera o limite disponível de R$ 150,00.",
      },
      {
        categoria: "TITULOS_VENCIDOS",
        posicao: null,
        detalhe: "O cliente tem 2 títulos vencidos, no total de R$ 1.985,00.",
      },
      {
        categoria: "PRODUTO_INATIVO",
        posicao: 6,
        detalhe: "O produto P9099 está inativo no catálogo.",
      },
      {
        categoria: "PRECO_DIFERENTE_DO_ERP",
        posicao: 1,
        detalhe:
          "O preço unitário do P9002 no documento é R$ 45,00. O preço de tabela é R$ 47,50.",
      },
    ],
    totalErpCentavos: 19_500,
    limiteDisponivelCentavos: 15_000,
    temItemNoCatalogo: true,
  },
  contrato: null,
});

openApiRegistry.registerPath({
  method: "post",
  path: "/triagem",
  tags: ["Triage"],
  summary: "Triage a PDF document",
  description:
    "Records document triage with an optional indicated customer. A rejected or unreadable file still creates an ERRO result. Triage accepts PDFs of up to 5 MB and three pages.",
  request: {
    body: {
      required: true,
      content: { "multipart/form-data": { schema: triageUploadSchema } },
    },
  },
  responses: {
    201: { description: "Triage recorded.", content: resultContent },
    400: problemResponse(
      "Invalid upload fields.",
      triageValidationProblemSchema,
    ),
    ...accessResponses,
    422: customerNotFound,
    503: problemResponse(
      "No model API key is configured.",
      triageUnavailableProblemSchema,
    ),
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/triagem/{id}",
  tags: ["Triage"],
  summary: "Open a document triage result",
  description: "The uploader and managers can view the triage result.",
  request: { params: triageIdSchema },
  responses: {
    200: {
      description: "Triage result.",
      content: {
        "application/json": {
          ...resultContent["application/json"],
          example: orderReviewExample,
        },
      },
    },
    ...documentResponses,
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/triagem/{id}/arquivo",
  tags: ["Triage"],
  summary: "Download the stored PDF",
  description: "The uploader and managers can view the file.",
  request: { params: triageIdSchema },
  responses: {
    200: {
      description: "Stored PDF served inline.",
      content: { "application/pdf": { schema: triagePdfSchema } },
      headers: {
        "Content-Disposition": {
          description: "Displays the PDF inline.",
          schema: { type: "string", example: "inline" },
        },
      },
    },
    ...documentResponses,
    404: problemResponse(
      "The document is missing or hidden (TRIAGEM_NAO_ENCONTRADA), or its PDF was not stored (ARQUIVO_NAO_GUARDADO).",
      triageDownloadProblemSchema,
    ),
  },
});

openApiRegistry.registerPath({
  method: "put",
  path: "/triagem/{id}/cliente",
  tags: ["Triage"],
  summary: "Choose the document customer",
  description:
    "The uploader and managers can choose the customer while the document is AGUARDANDO_CONFIRMACAO.",
  request: {
    params: triageIdSchema,
    body: {
      required: true,
      content: { "application/json": { schema: triageSelectCustomerSchema } },
    },
  },
  responses: {
    200: { description: "Customer selected.", content: resultContent },
    ...documentResponses,
    400: problemResponse(
      "Invalid document ID or selection body.",
      triageValidationProblemSchema,
    ),
    409: problemResponse(
      "The document is confirmed, discarded, or in ERRO.",
      triageSelectionConflictSchema,
    ),
    422: customerNotFound,
  },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/triagem/{id}/descartar",
  tags: ["Triage"],
  summary: "Discard a document triage",
  description:
    "The uploader and managers can discard a document in AGUARDANDO_CONFIRMACAO or ERRO.",
  request: { params: triageIdSchema },
  responses: {
    200: { description: "Triage discarded.", content: resultContent },
    ...documentResponses,
    409: problemResponse(
      "The document is already confirmed or discarded.",
      triageDiscardConflictSchema,
    ),
  },
});
