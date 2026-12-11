import { readContractTerms } from "../../shared/contracts/expired-contract.js";
import {
  findInvoicedOrderNumbers,
  findUnbilledOrderCandidates,
  findUnpaidReceivables,
} from "../../shared/credit/unpaid-receivables.js";
import { containsIgnoringCase } from "../../shared/database/contains-ignoring-case.js";
import type { Database } from "../../shared/database/create-database.js";
import { Prisma } from "../../shared/database/generated/client.js";
import {
  clientPortfolioFilter,
  portfolioWhere,
} from "../../shared/http/require-role.js";
import type { PortfolioUser } from "../../shared/http/require-role.js";
import type { CustomerRecord } from "./customer-identification.js";
import {
  triageExecutionSchema,
  triageReviewStateSchema,
} from "./triage.schemas.js";
import type { TriageResult } from "./triage.schemas.js";
import { TriageWriteRejected } from "./triage.service.js";
import type {
  NewTriage,
  OrderReviewReader,
  ReviewUpdate,
  StoredTriage,
  TriageRepository,
} from "./triage.service.js";

const customerSelection = {
  id: true,
  codigoErp: true,
  razaoSocial: true,
  cnpj: true,
  cidade: true,
  uf: true,
  status: true,
  codigoVendedor: true,
} satisfies Prisma.ClienteSelect;

const reviewProductSelection = {
  id: true,
  codigoErp: true,
  descricao: true,
  unidade: true,
  ativo: true,
  precoTabelaCentavos: true,
} satisfies Prisma.ProdutoSelect;

const triageSelection = {
  id: true,
  arquivo: true,
  enviadoPorId: true,
  enviadoEm: true,
  tipo: true,
  situacao: true,
  cliente: { select: customerSelection },
  execucoes: {
    take: 1,
    orderBy: [{ criadoEm: "desc" }, { id: "desc" }],
    select: {
      id: true,
      passos: true,
      ferramentasChamadas: true,
      resultado: true,
      erro: true,
      duracaoMs: true,
      modelo: true,
      tentativas: true,
      tokensEntrada: true,
      tokensSaida: true,
      custoEstimadoMicrodolares: true,
    },
  },
} satisfies Prisma.DocumentoSelect;

type TriageRow = Prisma.DocumentoGetPayload<{ select: typeof triageSelection }>;

function storedTriage(row: TriageRow | null): StoredTriage | null {
  const execution = row?.execucoes[0];
  if (!row || !execution) return null;
  const state = triageReviewStateSchema.safeParse(row.situacao);
  if (!state.success) return null;
  const execucao = triageExecutionSchema.safeParse({
    passos: execution.passos,
    ferramentasChamadas: execution.ferramentasChamadas,
    resultado: execution.resultado,
    erro: execution.erro,
    duracaoMs: execution.duracaoMs,
    modelo: execution.modelo,
    tentativas: execution.tentativas,
    tokensEntrada: execution.tokensEntrada,
    tokensSaida: execution.tokensSaida,
    custoEstimadoMicrodolares: execution.custoEstimadoMicrodolares,
  });
  if (!execucao.success) throw new Error("Invalid persisted triage execution.");
  return {
    id: row.id,
    arquivo: row.arquivo,
    enviadoPorId: row.enviadoPorId,
    enviadoEm: row.enviadoEm,
    tipo: row.tipo,
    situacao: state.data,
    cliente: row.cliente,
    execucao: execucao.data,
  };
}

function definitelyRejected(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2000" ||
      error.code === "P2002" ||
      error.code === "P2003" ||
      error.code === "P2025")
  );
}

export class PrismaTriageRepository
  implements TriageRepository, OrderReviewReader
{
  constructor(private readonly database: Database) {}

  findContractTerms(customerId: string) {
    return readContractTerms(this.database, customerId);
  }

  async contractNumberExists(
    numero: string,
    ignorarDocumentoId?: string,
  ): Promise<boolean> {
    const contract = await this.database.contrato.findUnique({
      where: { numero },
      select: { documentoId: true },
    });
    return (
      contract !== null &&
      (ignorarDocumentoId === undefined ||
        contract.documentoId !== ignorarDocumentoId)
    );
  }

  findByCnpj(cnpj: string): Promise<CustomerRecord | null> {
    return this.database.cliente.findUnique({
      where: { cnpj },
      select: customerSelection,
    });
  }

  findCustomerById(id: string): Promise<CustomerRecord | null> {
    return this.database.cliente.findUnique({
      where: { id },
      select: customerSelection,
    });
  }

  listForNameSearch(): Promise<CustomerRecord[]> {
    return this.database.cliente.findMany({ select: customerSelection });
  }

  findReviewProducts(codes: string[]) {
    if (codes.length === 0) return Promise.resolve([]);
    return this.database.produto.findMany({
      where: { codigoErp: { in: codes } },
      select: reviewProductSelection,
    });
  }

  async searchReviewProducts(term: string) {
    const limit = 10;
    const [exact, matches] = await Promise.all([
      this.database.produto.findUnique({
        where: { codigoErp: term.toUpperCase() },
        select: reviewProductSelection,
      }),
      this.database.produto.findMany({
        where: { descricao: containsIgnoringCase(term) },
        orderBy: { codigoErp: "asc" },
        take: limit,
        select: reviewProductSelection,
      }),
    ]);
    if (!exact) return matches;
    return [exact, ...matches.filter(({ id }) => id !== exact.id)].slice(
      0,
      limit,
    );
  }

  async findReviewCustomer(
    where: { id: string } | { codigoErp: string },
    viewer?: PortfolioUser,
  ) {
    const portfolio = viewer ? clientPortfolioFilter(viewer) : {};
    if (portfolio === null) return null;
    return this.database.cliente.findUnique({
      where: { ...where, ...portfolioWhere(portfolio) },
      select: {
        id: true,
        status: true,
        codigoVendedor: true,
        limiteCreditoCentavos: true,
      },
    });
  }

  findUnpaidReceivables(customerId: string) {
    return findUnpaidReceivables(this.database, [customerId]);
  }

  findUnbilledOrderCandidates(customerId: string) {
    return findUnbilledOrderCandidates(this.database, [customerId]);
  }

  findInvoicedOrderNumbers(orderNumbers: string[]) {
    return findInvoicedOrderNumbers(this.database, orderNumbers);
  }

  async record({ execucao, ...document }: NewTriage): Promise<StoredTriage> {
    let row: TriageRow;
    try {
      row = await this.database.documento.create({
        data: {
          ...document,
          execucoes: { create: execucao },
        },
        select: triageSelection,
      });
    } catch (error) {
      if (definitelyRejected(error)) throw new TriageWriteRejected();
      throw error;
    }
    const result = storedTriage(row);
    if (!result)
      throw new Error("The triage write did not return an execution.");
    return result;
  }

  async documentExists(id: string): Promise<boolean> {
    return (
      (await this.database.documento.findUnique({
        where: { id },
        select: { id: true },
      })) !== null
    );
  }

  async findById(id: string): Promise<StoredTriage | null> {
    return storedTriage(
      await this.database.documento.findUnique({
        where: { id },
        select: triageSelection,
      }),
    );
  }

  updateReview(
    id: string,
    allowedStates: readonly TriageResult["situacao"][],
    { passo, ...update }: ReviewUpdate,
  ): Promise<StoredTriage | null> {
    return this.database.$transaction(async (transaction) => {
      const { count } = await transaction.documento.updateMany({
        where: { id, situacao: { in: [...allowedStates] } },
        data: update,
      });
      if (count === 0) return null;

      const row = await transaction.documento.findUnique({
        where: { id },
        select: triageSelection,
      });
      const result = storedTriage(row);
      const executionId = row?.execucoes[0]?.id;
      if (!result || !executionId)
        throw new Error("The updated triage has no execution.");

      if (passo) {
        result.execucao.passos.push(passo);
        await transaction.execucaoAgente.update({
          where: { id: executionId },
          data: { passos: result.execucao.passos },
        });
      }
      return result;
    });
  }
}
