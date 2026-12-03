import type { ErpFieldError } from "../../shared/erp/erp-client.schemas.js";

export const ERP_REFUSAL_MESSAGES = {
  quantityLimit: {
    field: /quantidade|quantity/i,
    message: /m[aá]x|limit/i,
    format: (product: string) =>
      "a quantidade de " + product + " passa do máximo aceito por pedido",
  },
} as const;

export function translateErpRefusal(
  errors: readonly ErpFieldError[],
  products: Record<string, string>,
): string {
  for (const { campo, mensagem } of errors) {
    for (const rule of Object.values(ERP_REFUSAL_MESSAGES)) {
      if (
        !rule.field.test(campo + " " + mensagem) ||
        !rule.message.test(mensagem)
      )
        continue;

      const code = Object.keys(products).find((candidate) =>
        mensagem.toUpperCase().includes(candidate.toUpperCase()),
      );
      const position = /itens\[(\d+)\]/.exec(campo)?.[1];
      const name =
        code === undefined
          ? position === undefined
            ? undefined
            : Object.values(products)[Number(position)]
          : products[code];

      return rule.format(name ?? "um produto");
    }
  }
  return "o ERP recusou os dados do pedido";
}
