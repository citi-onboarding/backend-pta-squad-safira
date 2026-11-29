import type {
  OrigemTitulo,
  StatusTitulo,
} from "../../shared/database/generated/enums.js";
import type { ErpTitulo } from "../../shared/erp/erp-client.schemas.js";
import type { ErpClient } from "../../shared/erp/erp-client.service.js";
import type {
  PreparedPage,
  SyncRepository,
  TypeHandler,
} from "./sync.service.js";

// Receivable synchronization (BACK-04): what only receivables need. The cycle
// itself is run by SyncService, which builds this handler for its third run.

export interface TituloKey {
  numero: string;
  parcela: number;
}

export interface TituloData extends TituloKey {
  clienteId: string;
  pedidoErp: string;
  valorCentavos: number;
  emissao: Date;
  vencimento: Date;
  pagamento: Date | null;
  status: StatusTitulo;
  origem: OrigemTitulo;
  atualizadoNoErpEm: Date | null;
}

// The columns keep only a day (@db.Date): the day the ERP wrote, read before
// any offset, so "2026-03-15T22:00:00-03:00" stays 2026-03-15.
function erpDay(value: string): Date {
  return new Date(value.slice(0, 10));
}

export function toTituloData(
  titulo: ErpTitulo,
  parcela: number,
  clienteId: string,
): TituloData {
  return {
    numero: String(titulo.numero),
    parcela,
    clienteId,
    pedidoErp: String(titulo.pedidoErp),
    valorCentavos: titulo.valorCentavos,
    emissao: erpDay(titulo.emissao),
    vencimento: erpDay(titulo.vencimento),
    pagamento: titulo.pagamento === null ? null : erpDay(titulo.pagamento),
    status: titulo.status,
    origem: "ERP",
    atualizadoNoErpEm: new Date(titulo.atualizadoEm),
  };
}

// "1/3", "01/03", and "1 de 3" all give 1 (the spreadsheet diagnosis found
// the last two forms); anything else has no installment number.
const PARCELA = /^\s*(\d+)\s*(?:\/|de)\s*\d+\s*$/i;

export function parseParcela(value: string): number | null {
  const match = PARCELA.exec(value);
  return match?.[1] === undefined ? null : Number(match[1]);
}

export function tituloKey(key: TituloKey): string {
  return `${key.numero}|${String(key.parcela)}`;
}

type TitulosRepository = Pick<
  SyncRepository,
  | "findClienteIds"
  | "findTitulos"
  | "saveTitulos"
  | "countTitulosExcept"
  | "lastReceivableStart"
>;

async function prepareTitulos(
  repository: TitulosRepository,
  items: ErpTitulo[],
): Promise<PreparedPage<TituloData>> {
  const ids = new Map(
    (
      await repository.findClienteIds([
        ...new Set(items.map((item) => item.cliente)),
      ])
    ).map((cliente) => [cliente.codigoErp, cliente.id]),
  );
  const page: PreparedPage<TituloData> = { rows: [], skipped: [] };
  for (const item of items) {
    const codigo = `${String(item.numero)} ${item.parcela}`;
    const parcela = parseParcela(item.parcela);
    const clienteId = ids.get(item.cliente);
    if (parcela === null) {
      page.skipped.push({ codigo, motivo: "invalid installment" });
    } else if (clienteId === undefined) {
      page.skipped.push({ codigo, motivo: "client not in the portal" });
    } else {
      page.rows.push(toTituloData(item, parcela, clienteId));
    }
  }
  return page;
}

/** The receivable run of a cycle: keyed by numero and parcela. */
export function titulosHandler(
  erpClient: ErpClient,
  repository: TitulosRepository,
): TypeHandler<ErpTitulo, TituloData> {
  return {
    tipo: "SINCRONIZACAO_TITULOS",
    lastStart: () => repository.lastReceivableStart(),
    list: (query, options) => erpClient.listTitulos(query, options),
    readKey: (item) => `${String(item.numero)}|${item.parcela}`,
    prepare: (items) => prepareTitulos(repository, items),
    keyOf: (row) => tituloKey(row),
    labelOf: (row) => `${row.numero} ${String(row.parcela)}`,
    find: (rows) => repository.findTitulos(rows),
    save: (rows) => repository.saveTitulos(rows),
    fullLoadNeedsItems: false,
    // Receivables missing from a full load stay as they are; only their
    // count is logged.
    afterFullLoad: async (rows) => ({
      alterados: 0,
      log: {
        titulosForaDaCarga: await repository.countTitulosExcept(rows),
      },
    }),
  };
}
