import { z } from "zod";

/**
 * The only tools the agent may run (RN-19), all read-only. Each model request
 * offers its own part of this list, and the agent refuses any tool the request
 * did not offer.
 */
export const allowedTools = {
  buscar_cliente_por_cnpj: {
    description:
      "Read matching customer records using a CNPJ printed in the document.",
    arguments: z.strictObject({ cnpj: z.string().trim().min(1) }),
    onlyInContractExtraction: false,
  },
  buscar_cliente_por_nome: {
    description:
      "Read matching customer records using a name printed in the document.",
    arguments: z.strictObject({ nome: z.string().trim().min(1) }),
    onlyInContractExtraction: false,
  },
  // IA-04: answers only whether the number is registered.
  consultar_contratos: {
    description:
      "Read whether a contract with the number printed in the document is already registered. Returns only the number and whether it is registered.",
    arguments: z.strictObject({ numero: z.string().trim().min(1) }),
    onlyInContractExtraction: true,
  },
};

export type AllowedToolName = keyof typeof allowedTools;

export function isAllowedTool(name: string): name is AllowedToolName {
  return Object.hasOwn(allowedTools, name);
}

/** The tools one request offers: the contract lookup only to a contract extraction. */
export function offeredToolNames(
  extraction?: "pedido" | "contrato",
): AllowedToolName[] {
  return (Object.keys(allowedTools) as AllowedToolName[]).filter(
    (name) =>
      extraction === "contrato" || !allowedTools[name].onlyInContractExtraction,
  );
}
