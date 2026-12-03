import type { ErpFieldError } from "../../shared/erp/erp-client.schemas.js";

export function translateErpRefusal(
  errors: readonly ErpFieldError[],
  products: Record<string, string>,
): string {
  for (const { campo, mensagem } of errors) {
    const text = mensagem.toLowerCase();
    if (
      /quantidade|quantity/.test(campo.toLowerCase() + " " + text) &&
      /m[aá]x|limit/.test(text)
    ) {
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
      return (
        "a quantidade de " +
        (name ?? "um produto") +
        " passa do máximo aceito por pedido"
      );
    }
  }
  return "o ERP recusou os dados do pedido";
}
