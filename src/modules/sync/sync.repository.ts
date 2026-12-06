import type { Database } from "../../shared/database/create-database.js";
import type {
  ClienteData,
  CyclePage,
  ProdutoData,
  RunIds,
  RunOutcome,
  SyncRepository,
  SyncStatusSnapshot,
  SyncType,
  TypeStatus,
} from "./sync.service.js";
import type { TituloData, TituloKey } from "./sync-titulos.service.js";

// Any fixed number works: it only has to be the same in every process.
const SYNC_LOCK_KEY = 4_202_611;
const SYNC_TYPES: SyncType[] = [
  "SINCRONIZACAO_CLIENTES",
  "SINCRONIZACAO_PRODUTOS",
  "SINCRONIZACAO_TITULOS",
];
// A run still in progress after this long was left behind by a crashed process.
export const ABANDONED_AFTER_MS = 30 * 60 * 1000;

const clienteFields = {
  codigoErp: true,
  razaoSocial: true,
  cnpj: true,
  cidade: true,
  uf: true,
  segmento: true,
  codigoVendedor: true,
  limiteCreditoCentavos: true,
  status: true,
  atualizadoNoErpEm: true,
} as const;

const produtoFields = {
  codigoErp: true,
  descricao: true,
  categoria: true,
  unidade: true,
  precoTabelaCentavos: true,
  ativo: true,
  atualizadoNoErpEm: true,
} as const;

const tituloFields = {
  numero: true,
  parcela: true,
  clienteId: true,
  pedidoErp: true,
  valorCentavos: true,
  emissao: true,
  vencimento: true,
  pagamento: true,
  status: true,
  origem: true,
  atualizadoNoErpEm: true,
} as const;

type Transaction = Parameters<Parameters<Database["$transaction"]>[0]>[0];

export class PrismaSyncRepository implements SyncRepository {
  constructor(private readonly database: Database) {}

  findClientes(codes: string[]): Promise<ClienteData[]> {
    return this.database.cliente.findMany({
      where: { codigoErp: { in: codes } },
      select: clienteFields,
    });
  }

  findProdutos(codes: string[]): Promise<ProdutoData[]> {
    return this.database.produto.findMany({
      where: { codigoErp: { in: codes } },
      select: produtoFields,
    });
  }

  async saveClientes(rows: ClienteData[]): Promise<void> {
    await this.database.$transaction(
      rows.map((row) =>
        this.database.cliente.upsert({
          where: { codigoErp: row.codigoErp },
          create: row,
          update: row,
        }),
      ),
    );
  }

  async saveProdutos(rows: ProdutoData[]): Promise<void> {
    await this.database.$transaction(
      rows.map((row) =>
        this.database.produto.upsert({
          where: { codigoErp: row.codigoErp },
          create: row,
          update: row,
        }),
      ),
    );
  }

  async deactivateClientesExcept(codes: string[]): Promise<number> {
    const { count } = await this.database.cliente.updateMany({
      where: { codigoErp: { notIn: codes }, status: { not: "INATIVO" } },
      data: { status: "INATIVO" },
    });
    return count;
  }

  findClienteIds(
    codigosErp: string[],
  ): Promise<{ codigoErp: string; id: string }[]> {
    return this.database.cliente.findMany({
      where: { codigoErp: { in: codigosErp } },
      select: { codigoErp: true, id: true },
    });
  }

  findTitulos(keys: TituloKey[]): Promise<TituloData[]> {
    if (keys.length === 0) return Promise.resolve([]);
    return this.database.titulo.findMany({
      where: {
        OR: keys.map(({ numero, parcela }) => ({ numero, parcela })),
      },
      select: tituloFields,
    });
  }

  // A spreadsheet row with the same numero + parcela becomes the ERP row
  // (RN-09, RN-17): the upsert rewrites it with origem ERP.
  async saveTitulos(rows: TituloData[]): Promise<void> {
    await this.database.$transaction(
      rows.map((row) =>
        this.database.titulo.upsert({
          where: {
            numero_parcela: { numero: row.numero, parcela: row.parcela },
          },
          create: row,
          update: row,
        }),
      ),
    );
  }

  // Counted by the database: the keys go as two arrays, no row comes back.
  async countTitulosExcept(keys: TituloKey[]): Promise<number> {
    const [row] = await this.database.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count FROM "Titulo" t
      WHERE NOT EXISTS (
        SELECT 1
        FROM unnest(
          ${keys.map((key) => key.numero)}::text[],
          ${keys.map((key) => key.parcela)}::int[]
        ) AS read (numero, parcela)
        WHERE read.numero = t."numero" AND read.parcela = t."parcela"
      )`;
    return Number(row?.count ?? 0);
  }

  // A cycle is the set of sync rows sharing a start (startRun writes them
  // together, always with a client row, so client rows count the cycles);
  // history loads have another type and are never read.
  async listCycles(pagina: number, tamanho: number): Promise<CyclePage> {
    const where = { tipo: { in: SYNC_TYPES } };
    const [total, page, firstSuccesses] = await Promise.all([
      this.database.registroSincronizacao.count({
        where: { tipo: "SINCRONIZACAO_CLIENTES" },
      }),
      this.database.registroSincronizacao.groupBy({
        by: ["iniciouEm"],
        where,
        orderBy: { iniciouEm: "desc" },
        skip: (pagina - 1) * tamanho,
        take: tamanho,
      }),
      this.database.registroSincronizacao.groupBy({
        by: ["tipo"],
        where: { ...where, resultado: "SUCESSO" },
        _min: { iniciouEm: true },
      }),
    ]);
    const rows = await this.database.registroSincronizacao.findMany({
      where: { ...where, iniciouEm: { in: page.map((row) => row.iniciouEm) } },
      select: {
        tipo: true,
        iniciouEm: true,
        resultado: true,
        itensLidos: true,
        detalhe: true,
        relatorio: true,
      },
    });
    const primeiroSucesso: CyclePage["primeiroSucesso"] = {};
    for (const success of firstSuccesses) {
      const tipo = success.tipo as SyncType;
      if (success._min.iniciouEm !== null) {
        primeiroSucesso[tipo] = success._min.iniciouEm;
      }
    }
    return {
      total,
      ciclos: page.map(({ iniciouEm }) =>
        rows
          .filter((row) => row.iniciouEm.getTime() === iniciouEm.getTime())
          .map((row) => ({ ...row, tipo: row.tipo as SyncType })),
      ),
      primeiroSucesso,
    };
  }

  async deactivateProdutosExcept(codes: string[]): Promise<number> {
    const { count } = await this.database.produto.updateMany({
      where: { codigoErp: { notIn: codes }, ativo: true },
      data: { ativo: false },
    });
    return count;
  }

  saveClienteOnDemand(row: ClienteData, now: Date): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      if (await this.lockedAndBusy(transaction, now)) return false;
      await transaction.cliente.upsert({
        where: { codigoErp: row.codigoErp },
        create: row,
        update: row,
      });
      return true;
    });
  }

  deactivateClienteOnDemand(codigo: string, now: Date): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      if (await this.lockedAndBusy(transaction, now)) return false;
      await transaction.cliente.updateMany({
        where: { codigoErp: codigo },
        data: { status: "INATIVO" },
      });
      return true;
    });
  }

  // Takes the same advisory lock as startRun, so a scheduled run cannot start
  // between this check and the caller's write.
  private async lockedAndBusy(
    transaction: Transaction,
    now: Date,
  ): Promise<boolean> {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${SYNC_LOCK_KEY})`;
    const inProgress = await transaction.registroSincronizacao.count({
      where: {
        tipo: { in: SYNC_TYPES },
        resultado: "EM_ANDAMENTO",
        iniciouEm: { gte: new Date(now.getTime() - ABANDONED_AFTER_MS) },
      },
    });
    return inProgress > 0;
  }

  async lastSuccessfulStart(tipo: SyncType): Promise<Date | null> {
    const run = await this.database.registroSincronizacao.findFirst({
      where: { tipo, resultado: "SUCESSO" },
      orderBy: { iniciouEm: "desc" },
      select: { iniciouEm: true },
    });
    return run?.iniciouEm ?? null;
  }

  async lastReceivableStart(): Promise<Date | null> {
    const [run] = await this.database.$queryRaw<{ iniciouEm: Date }[]>`
      SELECT t."iniciouEm" FROM "RegistroSincronizacao" t
      WHERE t."tipo" = 'SINCRONIZACAO_TITULOS'
        AND t."resultado" IN ('SUCESSO', 'PARCIAL')
        AND EXISTS (
          SELECT 1 FROM "RegistroSincronizacao" c
          WHERE c."tipo" = 'SINCRONIZACAO_CLIENTES'
            AND c."iniciouEm" = t."iniciouEm"
            AND c."resultado" IN ('SUCESSO', 'PARCIAL')
        )
      ORDER BY t."iniciouEm" DESC
      LIMIT 1`;
    return run?.iniciouEm ?? null;
  }

  startRun(now: Date): Promise<RunIds | null> {
    return this.database.$transaction(async (transaction) => {
      // Serializes the check-and-insert across every API process; the lock is
      // released when this short transaction ends.
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${SYNC_LOCK_KEY})`;
      await transaction.registroSincronizacao.updateMany({
        where: {
          tipo: { in: SYNC_TYPES },
          resultado: "EM_ANDAMENTO",
          iniciouEm: { lt: new Date(now.getTime() - ABANDONED_AFTER_MS) },
        },
        data: {
          resultado: "FALHA",
          erros: 1,
          terminouEm: now,
          detalhe: "Run abandoned: still in progress after 30 minutes.",
          relatorio: { falha: { tipo: "EXECUCAO_INTERROMPIDA" } },
        },
      });
      const inProgress = await transaction.registroSincronizacao.count({
        where: { tipo: { in: SYNC_TYPES }, resultado: "EM_ANDAMENTO" },
      });
      if (inProgress > 0) {
        return null;
      }
      const clientes = await transaction.registroSincronizacao.create({
        data: {
          tipo: "SINCRONIZACAO_CLIENTES",
          iniciouEm: now,
          resultado: "EM_ANDAMENTO",
        },
        select: { id: true },
      });
      const produtos = await transaction.registroSincronizacao.create({
        data: {
          tipo: "SINCRONIZACAO_PRODUTOS",
          iniciouEm: now,
          resultado: "EM_ANDAMENTO",
        },
        select: { id: true },
      });
      const titulos = await transaction.registroSincronizacao.create({
        data: {
          tipo: "SINCRONIZACAO_TITULOS",
          iniciouEm: now,
          resultado: "EM_ANDAMENTO",
        },
        select: { id: true },
      });
      return {
        clientes: clientes.id,
        produtos: produtos.id,
        titulos: titulos.id,
      };
    });
  }

  async finishRun(
    id: string,
    outcome: RunOutcome & { terminouEm: Date },
  ): Promise<void> {
    await this.database.registroSincronizacao.update({
      where: { id },
      data: {
        terminouEm: outcome.terminouEm,
        resultado: outcome.resultado,
        itensLidos: outcome.itensLidos,
        erros: outcome.erros,
        pendencias: outcome.pendencias,
        detalhe: outcome.detalhe,
        relatorio: {
          itensIgnorados: outcome.itensIgnorados.map((item) => ({
            codigo: item.codigo,
            motivo: item.motivo,
          })),
          modo: outcome.modo,
          itensAlterados: outcome.itensAlterados,
          esperouPorLimite: outcome.esperouPorLimite,
          segundosAguardandoLimite: outcome.segundosAguardandoLimite,
          ...(outcome.falha === null ? {} : { falha: { ...outcome.falha } }),
        },
      },
    });
  }

  async isRunInProgress(now: Date): Promise<boolean> {
    const count = await this.database.registroSincronizacao.count({
      where: {
        tipo: { in: SYNC_TYPES },
        resultado: "EM_ANDAMENTO",
        iniciouEm: { gte: new Date(now.getTime() - ABANDONED_AFTER_MS) },
      },
    });
    return count > 0;
  }

  async statusSnapshot(): Promise<SyncStatusSnapshot> {
    const [clientes, produtos, titulos] = await Promise.all([
      this.typeStatus("SINCRONIZACAO_CLIENTES"),
      this.typeStatus("SINCRONIZACAO_PRODUTOS"),
      this.typeStatus("SINCRONIZACAO_TITULOS"),
    ]);
    return { clientes, produtos, titulos };
  }

  private async typeStatus(tipo: SyncType): Promise<TypeStatus> {
    const [latest, lastComplete] = await Promise.all([
      this.database.registroSincronizacao.findFirst({
        where: { tipo },
        orderBy: { iniciouEm: "desc" },
        select: { resultado: true },
      }),
      this.database.registroSincronizacao.findFirst({
        where: { tipo, resultado: { in: ["SUCESSO", "PARCIAL"] } },
        orderBy: { iniciouEm: "desc" },
        select: { terminouEm: true },
      }),
    ]);
    return {
      latestResult: latest?.resultado ?? null,
      lastCompleteEnd: lastComplete?.terminouEm ?? null,
    };
  }
}
