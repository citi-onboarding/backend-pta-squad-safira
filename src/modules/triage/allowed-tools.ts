import { z } from "zod";

import { codigoCliente } from "./triage.schemas.js";

const customerCodeArguments = z.strictObject({
  cliente: codigoCliente,
});

/**
 * The only tools the agent may run (RN-19), all read-only. The model request
 * offers exactly these, and any other request is refused.
 */
export const allowedTools = {
  buscar_cliente_por_cnpj: {
    description:
      "Read matching customer records using a CNPJ printed in the document.",
    arguments: z.strictObject({ cnpj: z.string().trim().min(1) }),
  },
  buscar_cliente_por_nome: {
    description:
      "Read matching customer records using a name printed in the document.",
    arguments: z.strictObject({ nome: z.string().trim().min(1) }),
  },
  buscar_produto: {
    description:
      "Read up to ten catalog matches by product code or partial description.",
    arguments: z.strictObject({ termo: z.string().trim().min(1) }),
  },
  situacao_do_cliente: {
    description: "Read the current registry status for a customer code.",
    arguments: customerCodeArguments,
  },
  consultar_credito: {
    description:
      "Read the current available credit in cents for a customer code.",
    arguments: customerCodeArguments,
  },
  consultar_titulos_vencidos: {
    description: "Read the overdue ERP receivables for a customer code.",
    arguments: customerCodeArguments,
  },
};

export type AllowedToolName = keyof typeof allowedTools;

export function isAllowedTool(name: string): name is AllowedToolName {
  return Object.hasOwn(allowedTools, name);
}
