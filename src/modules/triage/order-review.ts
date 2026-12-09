import type { OverdueReceivable } from "../../shared/credit/available-credit.js";
import { formatarReais } from "../../shared/money.js";
import { rollLengths } from "./roll-lengths.js";
import type { PropostaPedido, TriageResult } from "./triage.schemas.js";

type ProposedLine = PropostaPedido["itens"][number];
type OrderReview = NonNullable<TriageResult["pedido"]>;
type ReviewedItem = OrderReview["itens"][number];
export type ReviewProduct = NonNullable<ReviewedItem["produto"]>;

interface ReviewGroup {
  posicao: number;
  produto: ReviewProduct | null;
  lines: [ProposedLine, ...ProposedLine[]];
}

interface ReviewCredit {
  limiteDisponivelCentavos: number;
  overdue: readonly OverdueReceivable[];
}

const unitAliases: Readonly<Record<string, string>> = {
  UND: "UN",
  UNID: "UN",
  PC: "UN",
  PECA: "UN",
  MT: "M",
  MTS: "M",
  METRO: "M",
  METROS: "M",
  ROLO: "RL",
  CAIXA: "CX",
};

function normalizeUnit(unit: string | null): string | null {
  const normalized = unit
    ?.normalize("NFD")
    .replace(/[\p{M}.]/gu, "")
    .trim()
    .toUpperCase();
  return normalized ? (unitAliases[normalized] ?? normalized) : null;
}

function groupLines(
  lines: readonly ProposedLine[],
  products: readonly ReviewProduct[],
): ReviewGroup[] {
  const catalog = new Map(
    products.map((product) => [product.codigoErp, product]),
  );
  const byProduct = new Map<string, ReviewGroup>();
  const groups: ReviewGroup[] = [];

  for (const [index, line] of lines.entries()) {
    const produto =
      line.produto === null ? null : (catalog.get(line.produto) ?? null);
    const existing = produto === null ? undefined : byProduct.get(produto.id);
    if (existing) {
      existing.lines.push(line);
      continue;
    }

    const group: ReviewGroup = { posicao: index + 1, produto, lines: [line] };
    groups.push(group);
    if (produto) byProduct.set(produto.id, group);
  }
  return groups;
}

function reviewItem({ posicao, produto, lines }: ReviewGroup): ReviewedItem {
  const [first] = lines;
  const printedPrices = lines.flatMap(
    ({ preco_unitario_no_documento_centavos: price }) =>
      price === null ? [] : [price],
  );
  const priceDifference = produto
    ? printedPrices.find((price) => price !== produto.precoTabelaCentavos)
    : undefined;
  const common = {
    posicao,
    produto,
    trechos: lines.map(({ trecho_no_documento }) => trecho_no_documento),
    unidadeNoDocumento: first.unidade_no_documento,
    precoNoDocumentoCentavos: priceDifference ?? printedPrices[0] ?? null,
  };

  if (!produto?.ativo) {
    return {
      ...common,
      situacao: "SEM_CORRESPONDENCIA",
      quantidade: null,
      conversaoRolos: null,
    };
  }

  const catalogUnit = normalizeUnit(produto.unidade);
  const documentUnits = lines.map(({ unidade_no_documento }) =>
    normalizeUnit(unidade_no_documento),
  );
  const quantity = lines.reduce((total, line) => total + line.quantidade, 0);
  const metersPerRoll = rollLengths[produto.codigoErp];
  if (
    catalogUnit === "RL" &&
    metersPerRoll !== undefined &&
    documentUnits.every((unit) => unit === "M")
  ) {
    return {
      ...common,
      situacao: "REVISAR_UNIDADE",
      quantidade: null,
      conversaoRolos: {
        metrosPedidos: quantity,
        metrosPorRolo: metersPerRoll,
        rolos: Math.ceil(quantity / metersPerRoll),
      },
    };
  }

  if (
    catalogUnit === null ||
    documentUnits.some((unit) => unit !== catalogUnit) ||
    lines.some(({ quantidade }) => !Number.isInteger(quantidade)) ||
    !Number.isInteger(quantity)
  ) {
    return {
      ...common,
      situacao: "REVISAR_UNIDADE",
      quantidade: null,
      conversaoRolos: null,
    };
  }

  return {
    ...common,
    situacao: lines.length === 1 ? "CONFERIDO" : "CONFIRMAR_SOMA",
    quantidade: quantity,
    conversaoRolos: null,
  };
}

function alertAmount(cents: number): string {
  return formatarReais(cents).replace("\u00a0", " ");
}

export function calculateOrderReview(
  lines: readonly ProposedLine[],
  products: readonly ReviewProduct[],
  credit: ReviewCredit | null,
): OrderReview {
  const itens = groupLines(lines, products).map(reviewItem);
  const totalErpCentavos = itens.reduce(
    (total, { produto, quantidade }) =>
      produto?.ativo && quantidade !== null
        ? total + produto.precoTabelaCentavos * quantidade
        : total,
    0,
  );
  const alertas: OrderReview["alertas"] = [];
  const limiteDisponivelCentavos = credit?.limiteDisponivelCentavos ?? null;
  if (
    limiteDisponivelCentavos !== null &&
    totalErpCentavos > limiteDisponivelCentavos
  ) {
    alertas.push({
      categoria: "TOTAL_ACIMA_DO_LIMITE",
      detalhe: `O total de ${alertAmount(totalErpCentavos)} supera o limite disponível de ${alertAmount(limiteDisponivelCentavos)}.`,
    });
  }

  if (credit?.overdue.length) {
    const count = credit.overdue.length;
    const amount = credit.overdue.reduce(
      (sum, title) => sum + title.valorCentavos,
      0,
    );
    const title = count === 1 ? "título vencido" : "títulos vencidos";
    alertas.push({
      categoria: "TITULOS_VENCIDOS",
      detalhe: `O cliente tem ${String(count)} ${title}, no total de ${alertAmount(amount)}.`,
    });
  }

  for (const { produto, precoNoDocumentoCentavos } of itens) {
    if (!produto) continue;
    const { codigoErp, ativo, precoTabelaCentavos } = produto;
    if (!ativo) {
      alertas.push({
        categoria: "PRODUTO_INATIVO",
        detalhe: `O produto ${codigoErp} está inativo no catálogo.`,
      });
    }
    if (
      precoNoDocumentoCentavos !== null &&
      precoNoDocumentoCentavos !== precoTabelaCentavos
    ) {
      alertas.push({
        categoria: "PRECO_DIFERENTE_DO_ERP",
        detalhe: `O preço unitário do ${codigoErp} no documento é ${alertAmount(precoNoDocumentoCentavos)}. O preço de tabela é ${alertAmount(precoTabelaCentavos)}.`,
      });
    }
  }

  return {
    itens,
    alertas,
    totalErpCentavos,
    limiteDisponivelCentavos,
    temItemNoCatalogo: itens.some(({ produto }) => produto !== null),
  };
}
