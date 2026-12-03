import {
  type CleanResult,
  normalizeClientCode,
  normalizeCnpj,
  normalizeWords,
  type Origem,
  type PedidoItemLimpo,
  type StatusTitulo,
} from "./clean-spreadsheets.js";

export const ERP_RECEIVABLE_EXISTS = "título já existe no ERP";

export interface ErpOrder {
  numero: number;
  cliente: string;
  itens: readonly {
    produto: string;
    quantidade: number;
    precoUnitarioCentavos: number;
  }[];
}

export interface MatchingReferences {
  clientes: readonly {
    id: string;
    codigoErp: string;
    cnpj: string;
    razaoSocial: string;
  }[];
  produtos: readonly { id: string; codigoErp: string; unidade: string }[];
  titulos: readonly {
    numero: string;
    parcela: number;
    clienteId: string;
  }[];
  pedidos: ReadonlyMap<string, ErpOrder>;
}

export interface MatchedOrder {
  source: Origem;
  values: {
    numero: string;
    linha: number;
    data: string;
    clienteId: string;
    clienteNomeOriginal: string | null;
    produtoId: string;
    vendedorNome: string | null;
    quantidade: number;
    precoUnitarioCentavos: number;
    cancelado: boolean;
  };
}

export interface MatchedReceivable {
  source: Origem;
  values: {
    numero: string;
    parcela: number;
    clienteId: string;
    pedidoErp: string;
    valorCentavos: number;
    emissao: string;
    vencimento: string;
    pagamento: string | null;
    status: StatusTitulo;
  };
}

export type MatchDiscard = Origem & { motivo: string };
export type MatchPending = Origem & { motivos: string[] };
export type MatchCorrection = Origem & { problema: string };

interface Matches {
  pedidos: MatchedOrder[];
  titulos: MatchedReceivable[];
  descartes: MatchDiscard[];
  pendencias: MatchPending[];
  correcoes: MatchCorrection[];
}

function sourceOf({ arquivo, linhaPlanilha }: Origem): Origem {
  return { arquivo, linhaPlanilha };
}

function productCode(value: string): string {
  return value.trim().toUpperCase();
}

function addUnique<T>(index: Map<string, T | null>, key: string, value: T) {
  const previous = index.get(key);
  index.set(key, previous === undefined || previous === value ? value : null);
}

function indexCustomers(clientes: MatchingReferences["clientes"]) {
  const byCode = new Map<string, string | null>();
  const byCnpj = new Map<string, string | null>();
  const byName = new Map<string, string | null>();

  for (const cliente of clientes) {
    const code = normalizeClientCode(cliente.codigoErp);
    const cnpj = normalizeCnpj({ kind: "text", value: cliente.cnpj });
    const name = normalizeWords(cliente.razaoSocial);
    if (code !== null) addUnique(byCode, code, cliente.id);
    if (cnpj !== null) addUnique(byCnpj, cnpj, cliente.id);
    if (name !== "") addUnique(byName, name, cliente.id);
  }
  return { byCode, byCnpj, byName };
}

function addPending(result: Matches, source: Origem, ...motivos: string[]) {
  result.pendencias.push({ ...sourceOf(source), motivos });
}

function useCustomerSheet(
  rows: CleanResult["clientes"],
  lookupRows: CleanResult["clientLookupRows"],
  { byCode, byCnpj }: ReturnType<typeof indexCustomers>,
  result: Matches,
) {
  const aliases = new Map<string, string | null>();
  for (const row of rows) {
    const bySheetCode =
      row.codigo === null ? undefined : byCode.get(row.codigo);
    const bySheetCnpj = row.cnpj === null ? undefined : byCnpj.get(row.cnpj);
    if (
      bySheetCode === null ||
      bySheetCnpj === null ||
      (bySheetCode !== undefined &&
        bySheetCnpj !== undefined &&
        bySheetCode !== bySheetCnpj)
    ) {
      addPending(result, row, "conflicting ERP customer identifiers");
      continue;
    }

    const id = bySheetCode ?? bySheetCnpj;
    if (id === undefined) {
      addPending(result, row, "customer not found in ERP");
      continue;
    }
    if (row.codigo !== null) addUnique(aliases, row.codigo, id);
    result.descartes.push({
      ...sourceOf(row),
      motivo: "cliente já existe no ERP",
    });
  }

  // A duplicate client row can still point the same legacy code at a different customer.
  for (const { codigo, cnpj } of lookupRows) {
    if (codigo === null || cnpj === null) continue;
    const aliasedCustomer = aliases.get(codigo);
    if (!aliasedCustomer) continue;

    const customerByCnpj = byCnpj.get(cnpj);
    if (customerByCnpj !== undefined && customerByCnpj !== aliasedCustomer) {
      aliases.set(codigo, null);
    }
  }
  return aliases;
}

function orderCustomer(
  item: PedidoItemLimpo,
  lookups: ReturnType<typeof indexCustomers>,
  resolveCode: (code: string) => string | null | undefined,
) {
  if (item.clienteCodigo !== null) {
    return { id: resolveCode(item.clienteCodigo), originalName: null };
  }

  const name = item.clienteNome ?? "";
  const cnpj = /^[\d./-]+$/.test(name)
    ? normalizeCnpj({ kind: "text", value: name })
    : null;
  if (cnpj !== null) {
    return { id: lookups.byCnpj.get(cnpj), originalName: null };
  }
  return { id: lookups.byName.get(normalizeWords(name)), originalName: name };
}

function quantityMedians(items: CleanResult["pedidos"]) {
  const quantities = new Map<string, number[]>();
  for (const item of items) {
    const code = productCode(item.produto);
    const sample = quantities.get(code);
    if (sample === undefined) quantities.set(code, [item.quantidade]);
    else sample.push(item.quantidade);
  }

  const medians = new Map<string, number>();
  for (const [code, sample] of quantities) {
    if (sample.length < 10) continue;
    sample.sort((a, b) => a - b);
    const middle = sample.slice(
      Math.floor((sample.length - 1) / 2),
      Math.floor(sample.length / 2) + 1,
    );
    medians.set(
      code,
      middle.reduce((sum, quantity) => sum + quantity, 0) / middle.length,
    );
  }
  return medians;
}

function authoritativeItem(item: PedidoItemLimpo, order: ErpOrder | undefined) {
  if (order?.numero !== Number(item.numero)) return null;
  const matches = order.itens.filter(
    (line) => productCode(line.produto) === productCode(item.produto),
  );
  const line = matches.length === 1 ? matches[0] : undefined;
  return line === undefined ? null : { ...line, cliente: order.cliente };
}

function matchOrders(
  cleaned: CleanResult,
  references: MatchingReferences,
  lookups: ReturnType<typeof indexCustomers>,
  resolveCode: (code: string) => string | null | undefined,
  result: Matches,
) {
  const products = new Map<
    string,
    MatchingReferences["produtos"][number] | null
  >();
  for (const product of references.produtos) {
    addUnique(products, productCode(product.codigoErp), product);
  }
  const medians = quantityMedians(cleaned.pedidos);

  for (const item of cleaned.pedidos) {
    const code = productCode(item.produto);
    const product = products.get(code);
    if (!product) {
      addPending(result, item, "product not found or ambiguous in ERP");
      continue;
    }

    const { id: sourceCustomerId, originalName } = orderCustomer(
      item,
      lookups,
      resolveCode,
    );
    let clienteId = sourceCustomerId;
    let { quantidade, precoUnitarioCentavos } = item;
    const motivos: string[] = [];
    if (item.divergente) {
      const authoritative = authoritativeItem(
        item,
        references.pedidos.get(item.numero),
      );
      if (authoritative === null) {
        addPending(result, item, "divergent order item without an ERP match");
        continue;
      }
      const erpCode = normalizeClientCode(authoritative.cliente);
      clienteId = erpCode === null ? undefined : lookups.byCode.get(erpCode);
      ({ quantidade, precoUnitarioCentavos } = authoritative);
    } else {
      if (
        item.unidadeEscrita !== null &&
        productCode(item.unidadeEscrita) !== productCode(product.unidade)
      ) {
        motivos.push("quantity unit differs from ERP product unit");
      }
      const median = medians.get(code);
      if (median !== undefined && quantidade >= 20 * median) {
        motivos.push("quantidade muito acima do usual");
      }
    }

    if (!clienteId) {
      addPending(
        result,
        item,
        ...motivos,
        "customer not found or ambiguous in ERP",
      );
      continue;
    }
    if (motivos.length > 0) {
      addPending(result, item, ...motivos);
      continue;
    }
    if (item.divergente) {
      result.correcoes.push({
        ...sourceOf(item),
        problema: "divergent order item resolved from ERP",
      });
    }
    result.pedidos.push({
      source: sourceOf(item),
      values: {
        numero: item.numero,
        linha: item.linha,
        data: item.data,
        clienteId,
        clienteNomeOriginal: originalName,
        produtoId: product.id,
        vendedorNome: item.vendedorNome,
        quantidade,
        precoUnitarioCentavos,
        cancelado: item.cancelado,
      },
    });
  }
}

export function receivableKey(numero: string, parcela: number): string {
  return JSON.stringify([numero, parcela]);
}

function matchReceivables(
  cleaned: CleanResult,
  references: MatchingReferences,
  resolveCode: (code: string) => string | null | undefined,
  result: Matches,
) {
  const erpKeys = new Set<string>();
  const customersByNumber = new Map<string, string | null>();
  for (const { numero, parcela, clienteId } of references.titulos) {
    erpKeys.add(receivableKey(numero, parcela));
    addUnique(customersByNumber, numero, clienteId);
  }

  for (const row of cleaned.titulos) {
    const source = sourceOf(row);
    if (erpKeys.has(receivableKey(row.numero, row.parcela))) {
      result.descartes.push({ ...source, motivo: ERP_RECEIVABLE_EXISTS });
      continue;
    }
    if (row.divergente) {
      addPending(result, row, "divergent receivable without an ERP match");
      continue;
    }
    const clienteId =
      row.clienteCodigo === null
        ? customersByNumber.get(row.numero)
        : resolveCode(row.clienteCodigo);
    if (!clienteId) {
      addPending(
        result,
        row,
        "receivable customer not found or ambiguous in ERP",
      );
      continue;
    }
    if (row.pedidoErp === null) {
      addPending(result, row, "missing receivable order number");
      continue;
    }
    if (row.clienteCodigo === null) {
      result.correcoes.push({
        ...source,
        problema: "receivable customer resolved from ERP",
      });
    }
    result.titulos.push({
      source,
      values: {
        numero: row.numero,
        parcela: row.parcela,
        clienteId,
        pedidoErp: row.pedidoErp,
        valorCentavos: row.valorCentavos,
        emissao: row.emissao,
        vencimento: row.vencimento,
        pagamento: row.pagamento,
        status: row.status,
      },
    });
  }
}

export function matchWithErp(
  cleaned: CleanResult,
  references: MatchingReferences,
): Matches {
  const result: Matches = {
    pedidos: [],
    titulos: [],
    descartes: [],
    pendencias: [],
    correcoes: [],
  };
  const lookups = indexCustomers(references.clientes);
  const aliases = useCustomerSheet(
    cleaned.clientes,
    cleaned.clientLookupRows,
    lookups,
    result,
  );
  const resolveCode = (code: string) =>
    lookups.byCode.has(code) ? lookups.byCode.get(code) : aliases.get(code);

  matchOrders(cleaned, references, lookups, resolveCode, result);
  matchReceivables(cleaned, references, resolveCode, result);
  return result;
}
