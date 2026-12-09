import { z } from "zod";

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
};

export type AllowedToolName = keyof typeof allowedTools;

export function isAllowedTool(name: string): name is AllowedToolName {
  return Object.hasOwn(allowedTools, name);
}
