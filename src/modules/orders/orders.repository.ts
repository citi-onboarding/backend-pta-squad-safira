import { readContractTerms } from "../../shared/contracts/expired-contract.js";
import type {
  CreditReceivable,
  UnbilledOrderCandidate,
} from "../../shared/credit/available-credit.js";
import {
  findInvoicedOrderNumbers,
  findUnbilledOrderCandidates,
  findUnpaidReceivables,
} from "../../shared/credit/unpaid-receivables.js";
import { containsIgnoringCase } from "../../shared/database/contains-ignoring-case.js";
import type { Database } from "../../shared/database/create-database.js";
import type { StatusPedido } from "../../shared/database/generated/enums.js";
import { portfolioWhere } from "../../shared/http/require-role.js";
import type {
  OrderClientRecord,
  OrderListCriteria,
  OrderListRecord,
  OrderProductRecord,
  OrderRecord,
  OrdersRepository,
  PortfolioFilter,
  BlockForCreditInput,
  ReplaceItemsInput,
} from "./orders.service.js";

import {
  documentDraftProblem,
  isSubmissionStartStatus,
  SUBMISSION_START_STATUSES,
} from "./orders.service.js";
import type {
  CreateDocumentDraftInput,
  FinishSubmissionInput,
  LockSubmissionInput,
} from "./orders.service.js";

const clientFields = {
  id: true,
  codigoErp: true,
  razaoSocial: true,
  status: true,
  codigoVendedor: true,
  limiteCreditoCentavos: true,
} as const;

function orderListWhere({
  filter,
  clienteId,
  status,
  texto,
  digitosCnpj,
}: OrderListCriteria) {
  return {
    ...(clienteId === undefined ? {} : { clienteId }),
    ...(status === undefined ? {} : { status }),
    cliente: {
      ...portfolioWhere(filter),
      ...(texto === undefined
        ? {}
        : {
            OR: [
              { razaoSocial: containsIgnoringCase(texto) },
              { codigoErp: containsIgnoringCase(texto) },
              ...(digitosCnpj === undefined
                ? []
                : [{ cnpj: { contains: digitosCnpj } }]),
            ],
          }),
    },
  };
}

export class PrismaOrdersRepository implements OrdersRepository {
  constructor(private readonly database: Database) {}

  findContractTerms(customerId: string) {
    return readContractTerms(this.database, customerId);
  }

  findClient(
    id: string,
    filter: PortfolioFilter,
  ): Promise<OrderClientRecord | null> {
    // The portfolio filter is part of the lookup, so a client of another
    // portfolio is never loaded and answers like a missing one.
    return this.database.cliente.findFirst({
      where: { id, ...portfolioWhere(filter) },
      select: clientFields,
    });
  }

  findOrCreateDraft(
    clienteId: string,
    usuarioId: string,
  ): Promise<{ id: string; created: boolean }> {
    return this.database.$transaction(async (transaction) => {
      // No row exists to lock before the draft, so concurrent requests of the
      // same client and user wait on this key until the transaction ends.
      const key = `order-draft:${clienteId}:${usuarioId}`;
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;

      const draft = await transaction.pedido.findFirst({
        where: {
          clienteId,
          vendedorId: usuarioId,
          status: { in: ["RASCUNHO", "BLOQUEADO_POR_CREDITO"] },
        },
        orderBy: { criadoEm: "asc" },
        select: { id: true },
      });
      if (draft !== null) {
        return { id: draft.id, created: false };
      }

      const created = await transaction.pedido.create({
        data: {
          clienteId,
          vendedorId: usuarioId,
          status: "RASCUNHO",
          totalCentavos: 0,
          historico: {
            create: { de: null, para: "RASCUNHO", usuarioId },
          },
        },
        select: { id: true },
      });
      return { id: created.id, created: true };
    });
  }

  createDocumentDraft({
    clienteId,
    usuarioId,
    documentoId,
    confirmadoEm,
    requireEligibleDocument,
  }: CreateDocumentDraftInput): Promise<string> {
    return this.database.$transaction(async (transaction) => {
      const source = await transaction.documento.findUnique({
        where: { id: documentoId },
        select: {
          arquivo: true,
          clienteId: true,
          enviadoPorId: true,
          tipo: true,
          situacao: true,
        },
      });
      const { arquivo } = requireEligibleDocument(source);
      const draft = await transaction.pedido.create({
        data: {
          clienteId,
          documentoId,
          vendedorId: usuarioId,
          status: "RASCUNHO",
          totalCentavos: 0,
          historico: {
            create: {
              de: null,
              para: "RASCUNHO",
              usuarioId,
              motivo: `Criado pela triagem do documento ${arquivo}`,
            },
          },
        },
        select: { id: true },
      });

      const { count } = await transaction.documento.updateMany({
        where: {
          id: documentoId,
          situacao: "AGUARDANDO_CONFIRMACAO",
          tipo: "PEDIDO",
          clienteId,
        },
        data: {
          situacao: "CONFIRMADO",
          confirmadoPorId: usuarioId,
          confirmadoEm,
        },
      });
      if (count === 0) throw documentDraftProblem("DOCUMENTO_JA_CONFIRMADO");
      return draft.id;
    });
  }

  async findOrder(id: string): Promise<OrderRecord | null> {
    const order = await this.database.pedido.findUnique({
      where: { id },
      select: {
        id: true,
        numero: true,
        status: true,
        totalCentavos: true,
        numeroErp: true,
        chaveEnvio: true,
        criadoEm: true,
        atualizadoEm: true,
        cliente: { select: clientFields },
        vendedor: { select: { id: true, nome: true } },
        // In the order the user entered them; lines written before the
        // position existed all have 0 and fall back to the product.
        itens: {
          select: {
            produtoId: true,
            quantidade: true,
            precoUnitarioCentavos: true,
            subtotalCentavos: true,
            produto: {
              select: { codigoErp: true, descricao: true, unidade: true },
            },
          },
          orderBy: [
            { posicao: "asc" },
            { produto: { descricao: "asc" } },
            { produto: { codigoErp: "asc" } },
          ],
        },
        historico: {
          select: {
            de: true,
            para: true,
            motivo: true,
            em: true,
            usuario: { select: { id: true, nome: true } },
          },
          // The service sorts the history newest first, in one place.
        },
      },
    });
    if (order === null) return null;

    const { vendedor, itens, ...rest } = order;
    return {
      ...rest,
      criadoPor: vendedor,
      itens: itens.map(({ produto, ...line }) => ({ ...line, ...produto })),
    };
  }

  findProducts(ids: string[]): Promise<OrderProductRecord[]> {
    return this.database.produto.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        codigoErp: true,
        descricao: true,
        unidade: true,
        precoTabelaCentavos: true,
        ativo: true,
      },
    });
  }

  replaceItems({
    orderId,
    usuarioId,
    lines,
    totalCentavos,
    nextStatus,
  }: ReplaceItemsInput): Promise<"replaced" | "not-editable"> {
    return this.database.$transaction(async (transaction) => {
      // Locks the order row: a second change of the same order waits here and
      // then replaces the whole list, so two lists never mix.
      const [locked] = await transaction.$queryRaw<{ status: StatusPedido }[]>`
        SELECT status::text AS status FROM "Pedido" WHERE id = ${orderId} FOR UPDATE`;
      if (locked === undefined) return "not-editable";
      const next = nextStatus(locked.status);
      if (next === null) return "not-editable";

      await transaction.itemPedido.deleteMany({ where: { pedidoId: orderId } });
      await transaction.itemPedido.createMany({
        // The lines come in first-appearance order from the service.
        data: lines.map((line, posicao) => ({
          ...line,
          pedidoId: orderId,
          posicao,
        })),
      });
      await transaction.pedido.update({
        where: { id: orderId },
        data: { totalCentavos, status: next },
      });
      if (next !== locked.status) {
        await transaction.historicoStatus.create({
          data: { pedidoId: orderId, de: locked.status, para: next, usuarioId },
        });
      }
      return "replaced";
    });
  }

  findUnpaidReceivables(clienteId: string): Promise<CreditReceivable[]> {
    return findUnpaidReceivables(this.database, [clienteId]);
  }

  findUnbilledOrderCandidates(
    clienteId: string,
  ): Promise<UnbilledOrderCandidate[]> {
    return findUnbilledOrderCandidates(this.database, [clienteId]);
  }

  findInvoicedOrderNumbers(numerosErp: string[]): Promise<string[]> {
    return findInvoicedOrderNumbers(this.database, numerosErp);
  }

  blockForCredit({
    orderId,
    expectedUpdatedAt,
    usuarioId,
    motivo,
    novaChaveEnvio,
  }: BlockForCreditInput): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      // Conditional, so a sending that BACK-08 resumed is never overwritten.
      // The only status change of this transaction keeps the timeline order
      // defined, since HistoricoStatus.em is the transaction's now().
      const { count } = await transaction.pedido.updateMany({
        where: {
          id: orderId,
          status: "ENVIANDO",
          atualizadoEm: expectedUpdatedAt,
        },
        data: {
          status: "BLOQUEADO_POR_CREDITO",
          ...(novaChaveEnvio === undefined
            ? {}
            : { chaveEnvio: novaChaveEnvio }),
        },
      });
      if (count === 0) return false;
      await transaction.historicoStatus.create({
        data: {
          pedidoId: orderId,
          de: "ENVIANDO",
          para: "BLOQUEADO_POR_CREDITO",
          usuarioId,
          motivo,
        },
      });
      return true;
    });
  }

  lockSubmission({
    order,
    usuarioId,
    now,
    staleBefore,
  }: LockSubmissionInput): Promise<boolean> {
    const stale =
      order.status === "ENVIANDO" && order.atualizadoEm < staleBefore;
    if (!stale && !isSubmissionStartStatus(order.status))
      return Promise.resolve(false);

    return this.database.$transaction(async (transaction) => {
      const { count } = await transaction.pedido.updateMany({
        where: {
          id: order.id,
          atualizadoEm: order.atualizadoEm,
          status: stale ? "ENVIANDO" : { in: [...SUBMISSION_START_STATUSES] },
        },
        data: { status: "ENVIANDO", atualizadoEm: now },
      });
      if (count === 0) return false;
      await transaction.historicoStatus.create({
        data: {
          pedidoId: order.id,
          de: order.status,
          para: "ENVIANDO",
          usuarioId,
        },
      });
      return true;
    });
  }

  finishSubmission(input: FinishSubmissionInput): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const { count } = await transaction.pedido.updateMany({
        where: {
          id: input.orderId,
          status: "ENVIANDO",
          atualizadoEm: input.expectedUpdatedAt,
        },
        data: {
          status: input.status,
          ...(input.numeroErp === undefined
            ? {}
            : { numeroErp: input.numeroErp }),
          ...(input.chaveEnvio === undefined
            ? {}
            : { chaveEnvio: input.chaveEnvio }),
          ...(input.prices === undefined
            ? {}
            : { totalCentavos: input.prices.totalCentavos }),
        },
      });
      if (count === 0) return false;
      for (const line of input.prices?.lines ?? []) {
        await transaction.itemPedido.update({
          where: {
            pedidoId_produtoId: {
              pedidoId: input.orderId,
              produtoId: line.produtoId,
            },
          },
          data: {
            precoUnitarioCentavos: line.precoUnitarioCentavos,
            subtotalCentavos: line.subtotalCentavos,
          },
        });
      }
      await transaction.historicoStatus.create({
        data: {
          pedidoId: input.orderId,
          de: "ENVIANDO",
          para: input.status,
          usuarioId: input.usuarioId,
          motivo: input.motivo ?? null,
        },
      });
      return true;
    });
  }

  async findSalespersonName(codigoVendedor: string): Promise<string | null> {
    const user = await this.database.usuario.findFirst({
      where: { codigoVendedor, papel: "VENDEDOR", ativo: true },
      select: { nome: true },
    });
    return user?.nome ?? null;
  }

  async listOrders(
    criteria: OrderListCriteria,
  ): Promise<{ orders: OrderListRecord[]; total: number }> {
    const where = orderListWhere(criteria);
    // The order and the page are applied in the database. Under READ COMMITTED
    // the count may differ by an order created between the two statements.
    const [rows, total] = await this.database.$transaction([
      this.database.pedido.findMany({
        where,
        select: {
          id: true,
          numero: true,
          status: true,
          totalCentavos: true,
          numeroErp: true,
          criadoEm: true,
          cliente: {
            select: {
              id: true,
              codigoErp: true,
              razaoSocial: true,
              codigoVendedor: true,
            },
          },
          vendedor: { select: { id: true, nome: true } },
        },
        orderBy: [{ criadoEm: "desc" }, { id: "asc" }],
        skip: criteria.skip,
        take: criteria.take,
      }),
      this.database.pedido.count({ where }),
    ]);
    return {
      orders: rows.map(({ vendedor, ...order }) => ({
        ...order,
        criadoPor: vendedor,
      })),
      total,
    };
  }

  async findSalespersonNames(codes: string[]): Promise<Map<string, string>> {
    if (codes.length === 0) return new Map();
    const users = await this.database.usuario.findMany({
      where: { codigoVendedor: { in: codes }, papel: "VENDEDOR", ativo: true },
      select: { codigoVendedor: true, nome: true },
    });
    return new Map(
      users.flatMap(({ codigoVendedor, nome }) =>
        codigoVendedor === null ? [] : [[codigoVendedor, nome] as const],
      ),
    );
  }

  async listSalespersonCodesWithOrders(): Promise<string[]> {
    const clients = await this.database.cliente.findMany({
      where: { pedidos: { some: {} } },
      distinct: ["codigoVendedor"],
      select: { codigoVendedor: true },
      orderBy: { codigoVendedor: "asc" },
    });
    return clients.map(({ codigoVendedor }) => codigoVendedor);
  }
}
