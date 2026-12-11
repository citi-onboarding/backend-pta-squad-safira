import type { Database } from "../../shared/database/create-database.js";
import type {
  NoticesRepository,
  WaitingOrderRecord,
} from "./notices.service.js";

// E03 reads the orders directly: modules do not import the orders module.
export class PrismaNoticesRepository implements NoticesRepository {
  constructor(private readonly database: Database) {}

  async listOrdersWaitingForFinance(): Promise<WaitingOrderRecord[]> {
    const rows = await this.database.pedido.findMany({
      where: { status: "AGUARDANDO_FINANCEIRO" },
      select: {
        id: true,
        numero: true,
        totalCentavos: true,
        cliente: { select: { id: true, codigoErp: true, razaoSocial: true } },
        vendedor: { select: { id: true, nome: true } },
        historico: {
          where: { para: "AGUARDANDO_FINANCEIRO" },
          orderBy: { em: "desc" },
          take: 1,
          select: { em: true },
        },
      },
    });
    // The wait counts from the history only: an order without an entry into
    // AGUARDANDO_FINANCEIRO is not listed.
    return rows.flatMap(({ historico, ...order }) =>
      historico[0] ? [{ ...order, aguardandoDesde: historico[0].em }] : [],
    );
  }
}
