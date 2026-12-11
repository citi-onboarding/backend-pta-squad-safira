import type { z } from "zod";

import type { contractListItemSchema } from "../../shared/contracts/contract-list-item.schemas.js";
import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  CONTRACT_NOTICE_PROBLEM_TYPES,
  CONTRACT_PROBLEM_TYPES,
  contractCreateProblemSchema,
  contractDetailSchema,
  contractIdSchema,
  contractListSchema,
  contractNoticeProblemSchema,
  contractProblemSchema,
  contractsQuerySchema,
  createContractBodySchema,
  markNoticeHandledBodySchema,
} from "./contracts.schemas.js";

const createExample = {
  numero: "CT-EX-01",
  clienteId: "20000000-0000-4000-8000-000000000001",
  inicio: "2026-01-15",
  fim: "2027-01-14",
  avisoPrevioDias: 30,
  antecedenciaAvisoDias: 30,
  renovacaoAutomatica: false,
  temAditivo: false,
  arquivo: "CT-EX-01.pdf",
} satisfies z.input<typeof createContractBodySchema>;

const listItemExample = {
  id: "10000000-0000-4000-8000-000000000001",
  numero: createExample.numero,
  cliente: {
    id: createExample.clienteId,
    codigoErp: "C9001",
    razaoSocial: "Example Supply Client",
  },
  inicio: createExample.inicio,
  fim: createExample.fim,
  avisoPrevioDias: createExample.avisoPrevioDias,
  antecedenciaAvisoDias: createExample.antecedenciaAvisoDias,
  renovacaoAutomatica: createExample.renovacaoAutomatica,
  temAditivo: createExample.temAditivo,
  dataLimiteAviso: "2026-12-15",
  situacao: "AVISAR",
  diasAteDataLimite: 10,
  avisoTratadoEm: null,
  avisoTratadoPorNome: null,
} satisfies z.output<typeof contractListItemSchema>;

const listExample = {
  contratos: [listItemExample],
  resumo: { emDia: 0, avisar: 1, prazoDeAvisoVencido: 0, vencido: 0 },
} satisfies z.output<typeof contractListSchema>;

const detailExample = {
  ...listItemExample,
  prazoPagamentoDias: null,
  volumeMinimoCentavos: null,
  arquivo: createExample.arquivo,
  documentoId: null,
  criadoEm: "2026-12-05T12:00:00.000Z",
} satisfies z.output<typeof contractDetailSchema>;

const detailContent = {
  "application/json": { schema: contractDetailSchema, example: detailExample },
};

const problemContent = {
  "application/problem+json": { schema: contractProblemSchema },
};

const managerAccess = {
  401: { description: "A valid session is required.", content: problemContent },
  403: {
    description: "Only users with the GERENTE role may access contracts.",
    content: problemContent,
  },
};

openApiRegistry.registerPath({
  method: "get",
  path: "/contratos",
  tags: ["Contracts"],
  summary: "List contracts and notice status counts",
  description:
    "Returns all matching contracts without pagination, ordered by notice deadline and then contract number. Status counts include all contracts regardless of filters.",
  request: { query: contractsQuerySchema },
  responses: {
    200: {
      description:
        "Contracts with their current notice status and unfiltered counts.",
      content: {
        "application/json": {
          schema: contractListSchema,
          example: listExample,
        },
      },
    },
    400: { description: "Invalid query parameters.", content: problemContent },
    ...managerAccess,
  },
});

openApiRegistry.registerPath({
  method: "get",
  path: "/contratos/{id}",
  tags: ["Contracts"],
  summary: "Get a contract by ID",
  request: { params: contractIdSchema },
  responses: {
    200: { description: "Contract detail.", content: detailContent },
    400: { description: "Invalid contract ID.", content: problemContent },
    ...managerAccess,
    404: { description: "Contract not found.", content: problemContent },
  },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/contratos",
  tags: ["Contracts"],
  summary: "Save a reviewed contract",
  description:
    "Calculates and stores the notice deadline from the supplied end date and notice period. With documentoId, the document must be a CONTRATO awaiting confirmation: it is marked CONFIRMADO, with the signed-in manager and the time, in the same transaction as the contract.",
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: createContractBodySchema,
          example: createExample,
        },
      },
    },
  },
  responses: {
    201: { description: "Contract saved.", content: detailContent },
    400: {
      description:
        "Invalid contract body. A start date before 0001-01-01 is reported in errors with path inicio. An end date before the start date or a notice deadline before 0001-01-01 also returns 400.",
      content: problemContent,
    },
    ...managerAccess,
    409: {
      description:
        "CONTRATO_JA_CADASTRADO: a contract with this number already exists. DOCUMENTO_JA_CONFIRMADO: the document of documentoId was already confirmed.",
      content: {
        "application/problem+json": {
          schema: contractCreateProblemSchema,
          example: {
            type: CONTRACT_PROBLEM_TYPES.CONTRATO_JA_CADASTRADO,
            title: "Conflict",
            status: 409,
            detail: "A contract with this number already exists.",
            instance: "/contratos",
            requestId: "example-request",
            codigo: "CONTRATO_JA_CADASTRADO",
          } satisfies z.output<typeof contractCreateProblemSchema>,
        },
      },
    },
    422: {
      description:
        "CLIENTE_NAO_ENCONTRADO or DOCUMENTO_NAO_ENCONTRADO: the referenced client or document does not exist. DOCUMENTO_INVALIDO: the document is not a CONTRATO awaiting confirmation.",
      content: {
        "application/problem+json": {
          schema: contractCreateProblemSchema,
          example: {
            type: CONTRACT_PROBLEM_TYPES.CLIENTE_NAO_ENCONTRADO,
            title: "Unprocessable Content",
            status: 422,
            detail: "The referenced client does not exist.",
            instance: "/contratos",
            requestId: "example-request",
            codigo: "CLIENTE_NAO_ENCONTRADO",
          } satisfies z.output<typeof contractCreateProblemSchema>,
        },
      },
    },
  },
});

function noticeProblemExample(
  codigo: keyof typeof CONTRACT_NOTICE_PROBLEM_TYPES,
  detail: string,
) {
  return {
    value: {
      type: CONTRACT_NOTICE_PROBLEM_TYPES[codigo],
      title: "Conflict",
      status: 409,
      detail,
      instance: "/contratos/10000000-0000-4000-8000-000000000001/aviso-tratado",
      requestId: "example-request",
      codigo,
    } satisfies z.output<typeof contractNoticeProblemSchema>,
  };
}

// E03: the signed-in manager marks a contract notice as handled.
openApiRegistry.registerPath({
  method: "post",
  path: "/contratos/{id}/aviso-tratado",
  tags: ["Contracts"],
  summary: "Mark a contract notice as handled",
  description:
    "Stores the signed-in manager and the time as who handled the notice of a contract in AVISAR or PRAZO_DE_AVISO_VENCIDO. A handled notice leaves GET /avisos and does not come back, even when the contract moves to PRAZO_DE_AVISO_VENCIDO. The contract status does not change. The body is empty: no body or an empty JSON object.",
  request: {
    params: contractIdSchema,
    body: {
      required: false,
      content: {
        "application/json": { schema: markNoticeHandledBodySchema },
      },
    },
  },
  responses: {
    200: {
      description: "Notice handled; the contract detail with who and when.",
      content: {
        "application/json": {
          schema: contractDetailSchema,
          example: {
            ...detailExample,
            avisoTratadoEm: "2026-12-10T13:00:00.000Z",
            avisoTratadoPorNome: "Fernanda Cavalcanti",
          } satisfies z.output<typeof contractDetailSchema>,
        },
      },
    },
    400: {
      description:
        "Invalid contract ID, a JSON body with any field, or a body that is not JSON.",
      content: problemContent,
    },
    ...managerAccess,
    404: { description: "Contract not found.", content: problemContent },
    409: {
      description:
        "AVISO_JA_TRATADO: the notice was already handled. CONTRATO_SEM_AVISO: the contract is EM_DIA or VENCIDO.",
      content: {
        "application/problem+json": {
          schema: contractNoticeProblemSchema,
          examples: {
            AVISO_JA_TRATADO: noticeProblemExample(
              "AVISO_JA_TRATADO",
              "The notice of this contract is already handled.",
            ),
            CONTRATO_SEM_AVISO: noticeProblemExample(
              "CONTRATO_SEM_AVISO",
              "The contract has no notice to handle.",
            ),
          },
        },
      },
    },
  },
});
