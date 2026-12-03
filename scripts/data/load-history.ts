import { randomUUID } from "node:crypto";

import type { Database } from "../../src/shared/database/create-database.js";
import { Prisma } from "../../src/shared/database/generated/client.js";
import {
  cleanSpreadsheets,
  type CleanResult,
  type Origem,
  summarizeCleaning,
} from "./clean-spreadsheets.js";
import {
  ERP_RECEIVABLE_EXISTS,
  type ErpOrder,
  type MatchDiscard,
  type MatchedOrder,
  type MatchedReceivable,
  matchWithErp,
  receivableKey,
} from "./match-with-erp.js";
import type { Cell, Spreadsheets } from "./read-spreadsheets.js";

const BATCH_SIZE = 500;

export interface HistoryCounts extends Prisma.InputJsonObject {
  lidas: number;
  carregadas: number;
  corrigidas: number;
  descartadas: number;
  pendentes: number;
}

interface SourceReference extends Prisma.InputJsonObject {
  arquivo: string;
  linhaPlanilha: number;
}
type ReportCell =
  Exclude<Cell, { kind: "date" }> | { kind: "date"; value: string };
type OriginalCells = Record<string, ReportCell>;
type FileReport = HistoryCounts & {
  arquivo: string;
  emBranco: number;
  porTipo: {
    correcoes: Record<string, number>;
    descartes: Record<string, number>;
    pendencias: Record<string, number>;
  };
  correcoes: { linhaPlanilha: number; problema: string }[];
  descartes: {
    linhaPlanilha: number;
    motivo: string;
    duplicataDe?: SourceReference;
    celulas: OriginalCells;
  }[];
  pendencias: {
    linhaPlanilha: number;
    motivos: string[];
    celulas: OriginalCells;
  }[];
};

export interface HistoryReport extends Prisma.InputJsonObject {
  totais: HistoryCounts;
  arquivos: FileReport[];
}

interface LoadHistoryOptions {
  database: Database;
  spreadsheets: Spreadsheets;
  findErpOrder: (numero: number) => Promise<ErpOrder | null>;
}

function* batches<T>(rows: readonly T[]): Generator<T[]> {
  for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
    yield rows.slice(offset, offset + BATCH_SIZE);
  }
}

async function erpReceivables(database: Database, cleaned: CleanResult) {
  const numbers = [...new Set(cleaned.titulos.map((row) => row.numero))];
  const rows: { numero: string; parcela: number; clienteId: string }[] = [];
  for (const batch of batches(numbers)) {
    rows.push(
      ...(await database.titulo.findMany({
        where: { origem: "ERP", numero: { in: batch } },
        select: { numero: true, parcela: true, clienteId: true },
      })),
    );
  }
  return rows;
}

async function erpOrders(
  cleaned: CleanResult,
  findErpOrder: LoadHistoryOptions["findErpOrder"],
) {
  const orders = new Map<string, ErpOrder>();
  const knownOrders = new Map<number, ErpOrder | null>();

  for (const item of cleaned.pedidos) {
    if (!item.divergente || !/^\d+$/.test(item.numero)) continue;
    const number = Number(item.numero);
    if (!Number.isSafeInteger(number) || number <= 0) continue;
    let order = knownOrders.get(number);
    if (order === undefined) {
      order = await findErpOrder(number);
      knownOrders.set(number, order);
    }
    if (order !== null) orders.set(item.numero, order);
  }
  return orders;
}

function indexSourceRows(spreadsheets: Spreadsheets) {
  return new Map(
    Object.values(spreadsheets).map((sheet) => [
      sheet.file,
      new Map(sheet.rows.map((row) => [row.rowNumber, row.cells])),
    ]),
  );
}

function sourceCells(
  index: ReturnType<typeof indexSourceRows>,
  { arquivo, linhaPlanilha }: Origem,
) {
  const cells = index.get(arquivo)?.get(linhaPlanilha);
  if (cells === undefined) throw new Error("Missing original spreadsheet row.");
  return cells;
}

function reportCells(cells: Record<string, Cell>): OriginalCells {
  return Object.fromEntries(
    Object.entries(cells).map(([column, cell]) => [
      column,
      cell.kind === "date"
        ? { kind: "date", value: cell.value.toISOString() }
        : cell,
    ]),
  );
}

function countOccurrences(reasons: string[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const reason of reasons)
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return Object.fromEntries(counts);
}

function buildReport(
  spreadsheets: Spreadsheets,
  originalRows: ReturnType<typeof indexSourceRows>,
  cleaned: CleanResult,
  matched: ReturnType<typeof matchWithErp>,
  protectedReceivables: MatchDiscard[],
): HistoryReport {
  const corrections = [...cleaned.correcoes, ...matched.correcoes];
  const discarded: (MatchDiscard & { duplicataDe?: Origem })[] = [
    ...cleaned.descartes,
    ...matched.descartes,
    ...protectedReceivables,
  ];
  const pending = [...cleaned.pendencias, ...matched.pendencias];
  const protectedRows = new Set(
    protectedReceivables.map((row) => row.linhaPlanilha),
  );
  const loadedByFile = countOccurrences([
    ...matched.pedidos.map(({ source }) => source.arquivo),
    ...matched.titulos
      .filter(({ source }) => !protectedRows.has(source.linhaPlanilha))
      .map(({ source }) => source.arquivo),
  ]);
  const byRow = (a: Origem, b: Origem) => a.linhaPlanilha - b.linhaPlanilha;

  const arquivos = summarizeCleaning(spreadsheets, cleaned).map(
    ({ arquivo, lidas, emBranco }): FileReport => {
      const fromFile = (row: Origem) => row.arquivo === arquivo;
      const correcoes = corrections
        .filter(fromFile)
        .sort(byRow)
        .map(({ linhaPlanilha, problema }) => ({ linhaPlanilha, problema }));
      const descartes = discarded
        .filter(fromFile)
        .sort(byRow)
        .map((row) => ({
          linhaPlanilha: row.linhaPlanilha,
          motivo: row.motivo,
          ...(row.duplicataDe !== undefined
            ? {
                duplicataDe: {
                  arquivo: row.duplicataDe.arquivo,
                  linhaPlanilha: row.duplicataDe.linhaPlanilha,
                },
              }
            : {}),
          celulas: reportCells(sourceCells(originalRows, row)),
        }));
      const pendencias = pending
        .filter(fromFile)
        .sort(byRow)
        .map((row) => ({
          linhaPlanilha: row.linhaPlanilha,
          motivos: row.motivos,
          celulas: reportCells(sourceCells(originalRows, row)),
        }));
      const carregadas = loadedByFile[arquivo] ?? 0;

      if (lidas !== carregadas + descartes.length + pendencias.length) {
        throw new Error("Historical load counts do not reconcile.");
      }
      return {
        arquivo,
        lidas,
        emBranco,
        carregadas,
        corrigidas: new Set(correcoes.map((row) => row.linhaPlanilha)).size,
        descartadas: descartes.length,
        pendentes: pendencias.length,
        porTipo: {
          correcoes: countOccurrences(correcoes.map((row) => row.problema)),
          descartes: countOccurrences(descartes.map((row) => row.motivo)),
          pendencias: countOccurrences(
            pendencias.flatMap((row) => row.motivos),
          ),
        },
        correcoes,
        descartes,
        pendencias,
      };
    },
  );
  const totais = arquivos.reduce<HistoryCounts>(
    (sum, file) => ({
      lidas: sum.lidas + file.lidas,
      carregadas: sum.carregadas + file.carregadas,
      corrigidas: sum.corrigidas + file.corrigidas,
      descartadas: sum.descartadas + file.descartadas,
      pendentes: sum.pendentes + file.pendentes,
    }),
    { lidas: 0, carregadas: 0, corrigidas: 0, descartadas: 0, pendentes: 0 },
  );
  return { totais, arquivos };
}

async function saveOrders(
  transaction: Prisma.TransactionClient,
  originalRows: ReturnType<typeof indexSourceRows>,
  rows: MatchedOrder[],
) {
  for (const batch of batches(rows)) {
    const values = batch.map(({ source, values: row }) => {
      const originalClient = sourceCells(originalRows, source).Cliente;
      const originalName =
        row.clienteNomeOriginal !== null && originalClient?.kind === "text"
          ? originalClient.value
          : row.clienteNomeOriginal;
      return Prisma.sql`(
        ${randomUUID()}, ${row.numero}, ${row.linha}::int,
        ${row.data}::date, ${row.clienteId}, ${originalName},
        ${row.produtoId}, ${row.vendedorNome}, ${row.quantidade}::int,
        ${row.precoUnitarioCentavos}::int, ${row.cancelado}
      )`;
    });
    await transaction.$executeRaw`
      INSERT INTO "PedidoHistorico" (
        "id", "numero", "linha", "data", "clienteId", "clienteNomeOriginal",
        "produtoId", "vendedorNome", "quantidade", "precoUnitarioCentavos", "cancelado"
      ) VALUES ${Prisma.join(values)}
      ON CONFLICT ("numero", "linha") DO UPDATE SET
        "data" = EXCLUDED."data",
        "clienteId" = EXCLUDED."clienteId",
        "clienteNomeOriginal" = EXCLUDED."clienteNomeOriginal",
        "produtoId" = EXCLUDED."produtoId",
        "vendedorNome" = EXCLUDED."vendedorNome",
        "quantidade" = EXCLUDED."quantidade",
        "precoUnitarioCentavos" = EXCLUDED."precoUnitarioCentavos",
        "cancelado" = EXCLUDED."cancelado"
    `;
  }
}

async function saveReceivables(
  transaction: Prisma.TransactionClient,
  rows: MatchedReceivable[],
): Promise<MatchDiscard[]> {
  const protectedRows: MatchDiscard[] = [];
  for (const batch of batches(rows)) {
    const values = batch.map(
      ({ values: row }) => Prisma.sql`(
      ${randomUUID()}, ${row.numero}, ${row.parcela}::int, ${row.clienteId},
      ${row.pedidoErp}, ${row.valorCentavos}::int, ${row.emissao}::date,
      ${row.vencimento}::date, ${row.pagamento}::date, ${row.status}::"StatusTitulo",
      'PLANILHA', NULL, CURRENT_TIMESTAMP
    )`,
    );
    const written = await transaction.$queryRaw<
      { numero: string; parcela: number }[]
    >`
      INSERT INTO "Titulo" (
        "id", "numero", "parcela", "clienteId", "pedidoErp", "valorCentavos",
        "emissao", "vencimento", "pagamento", "status", "origem", "atualizadoNoErpEm",
        "atualizadoEm"
      ) VALUES ${Prisma.join(values)}
      ON CONFLICT ("numero", "parcela") DO UPDATE SET
        "clienteId" = EXCLUDED."clienteId",
        "pedidoErp" = EXCLUDED."pedidoErp",
        "valorCentavos" = EXCLUDED."valorCentavos",
        "emissao" = EXCLUDED."emissao",
        "vencimento" = EXCLUDED."vencimento",
        "pagamento" = EXCLUDED."pagamento",
        "status" = EXCLUDED."status",
        "origem" = EXCLUDED."origem",
        "atualizadoNoErpEm" = EXCLUDED."atualizadoNoErpEm",
        "atualizadoEm" = EXCLUDED."atualizadoEm"
      WHERE "Titulo"."origem" = 'PLANILHA'
      RETURNING "numero", "parcela"
    `;
    const loaded = new Set(
      written.map(({ numero, parcela }) => receivableKey(numero, parcela)),
    );
    for (const { source, values: row } of batch) {
      if (!loaded.has(receivableKey(row.numero, row.parcela))) {
        protectedRows.push({ ...source, motivo: ERP_RECEIVABLE_EXISTS });
      }
    }
  }
  return protectedRows;
}

export async function loadHistory({
  database,
  spreadsheets,
  findErpOrder,
}: LoadHistoryOptions): Promise<HistoryReport> {
  const iniciouEm = new Date();
  const cleaned = cleanSpreadsheets(spreadsheets);
  const originalRows = indexSourceRows(spreadsheets);
  const [clientes, produtos, titulos] = await Promise.all([
    database.cliente.findMany({
      select: { id: true, codigoErp: true, cnpj: true, razaoSocial: true },
    }),
    database.produto.findMany({
      select: { id: true, codigoErp: true, unidade: true },
    }),
    erpReceivables(database, cleaned),
  ]);
  const pedidos = await erpOrders(cleaned, findErpOrder);
  const matched = matchWithErp(cleaned, {
    clientes,
    produtos,
    titulos,
    pedidos,
  });

  return database.$transaction(
    async (transaction) => {
      await saveOrders(transaction, originalRows, matched.pedidos);
      const protectedReceivables = await saveReceivables(
        transaction,
        matched.titulos,
      );
      const report = buildReport(
        spreadsheets,
        originalRows,
        cleaned,
        matched,
        protectedReceivables,
      );
      await transaction.registroSincronizacao.create({
        data: {
          tipo: "CARGA_HISTORICO",
          iniciouEm,
          terminouEm: new Date(),
          resultado: report.totais.pendentes === 0 ? "SUCESSO" : "PARCIAL",
          itensLidos: report.totais.lidas,
          erros: 0,
          pendencias: report.totais.pendentes,
          relatorio: report,
        },
        select: { id: true },
      });
      return report;
    },
    { timeout: 120_000 },
  );
}
