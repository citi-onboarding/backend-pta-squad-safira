import type {
  ErpCliente,
  ErpPage,
  ErpTitulo,
  ErpTituloPageQuery,
} from "../../shared/erp/erp-client.schemas.js";
import { ErpRecusouError } from "../../shared/erp/erp-client.service.js";
import type { ErpCreditReader } from "./orders.service.js";

// Simulated ERP for the credit check (BACK-07): the ERP is an external
// dependency. It answers like the real client: pages of receivables, a 404
// refusal for an unknown client, and the client's typed errors when told to.

export function erpCliente(
  codigo: string,
  overrides: Partial<ErpCliente> = {},
): ErpCliente {
  return {
    codigo,
    razaoSocial: `Cliente ${codigo}`,
    cnpj: "11222333000181",
    cidade: "Recife",
    uf: "PE",
    segmento: "Construtora",
    limiteCreditoCentavos: 1_000_000,
    vendedor: "Patrícia Lins",
    dataCadastro: "2025-01-10",
    status: "ATIVO",
    atualizadoEm: "2026-11-30T10:00:00-03:00",
    ...overrides,
  };
}

let nextNumero = 90_000;

export function erpTitulo(
  cliente: string,
  overrides: Partial<ErpTitulo> = {},
): ErpTitulo {
  nextNumero += 1;
  return {
    numero: nextNumero,
    cliente,
    pedidoErp: 4_000,
    parcela: "1/1",
    valorCentavos: 100_000,
    emissao: "2026-11-20",
    vencimento: "2026-12-20",
    pagamento: null,
    status: "EM_ABERTO",
    atualizadoEm: "2026-11-30T10:00:00-03:00",
    ...overrides,
  };
}

export class FakeErpCreditReader implements ErpCreditReader {
  readonly clientes = new Map<string, ErpCliente>();
  readonly titulos = new Map<string, ErpTitulo[]>();
  /** Every call, in order, for the tests that count ERP calls. */
  readonly calls: string[] = [];
  /** Thrown by the next getCliente, when set. */
  getClienteError: Error | undefined;
  /** Thrown by listTitulos for this page, when set. */
  listTitulosError: { pagina: number; error: Error } | undefined;
  /** Runs before each page of receivables is answered, when set. */
  beforeListTitulos: (() => void) | undefined;

  getCliente(codigo: string): Promise<ErpCliente> {
    this.calls.push(`getCliente ${codigo}`);
    if (this.getClienteError !== undefined) {
      return Promise.reject(this.getClienteError);
    }
    const cliente = this.clientes.get(codigo);
    return cliente === undefined
      ? Promise.reject(new ErpRecusouError(404, "Cliente não encontrado."))
      : Promise.resolve({ ...cliente });
  }

  listTitulos(query: ErpTituloPageQuery = {}): Promise<ErpPage<ErpTitulo>> {
    const pagina = query.pagina ?? 1;
    const tamanho = query.tamanho ?? 50;
    this.calls.push(
      `listTitulos ${query.cliente ?? "*"} ${String(pagina)} ${String(tamanho)}`,
    );
    this.beforeListTitulos?.();
    if (this.listTitulosError?.pagina === pagina) {
      return Promise.reject(this.listTitulosError.error);
    }
    const all =
      query.cliente === undefined
        ? [...this.titulos.values()].flat()
        : (this.titulos.get(query.cliente) ?? []);
    return Promise.resolve({
      dados: all.slice((pagina - 1) * tamanho, pagina * tamanho),
      pagina,
      tamanho,
      total: all.length,
      totalPaginas: Math.max(1, Math.ceil(all.length / tamanho)),
    });
  }
}
