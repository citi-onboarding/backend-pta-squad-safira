import type { z } from "zod";

import type { contractListItemSchema } from "../../shared/contracts/contract-list-item.schemas.js";
import {
  addBusinessDays,
  businessDate,
} from "../../shared/credit/business-date.js";
import type {
  noticesSchema,
  orderWaitingForFinanceSchema,
} from "./notices.schemas.js";

type ContractListItem = z.infer<typeof contractListItemSchema>;
type Notices = z.infer<typeof noticesSchema>;
type OrderWaitingForFinance = z.infer<typeof orderWaitingForFinanceSchema>;

/** The contract list, read as GET /contratos reads it (wired by the app). */
export interface ContractNoticeSource {
  listContracts(): Promise<ContractListItem[]>;
}

export type WaitingOrderRecord = Omit<
  OrderWaitingForFinance,
  "aguardandoDesde"
> & { aguardandoDesde: Date };

export interface NoticesRepository {
  /** Orders in AGUARDANDO_FINANCEIRO, with the last time they entered it. */
  listOrdersWaitingForFinance(): Promise<WaitingOrderRecord[]>;
}

// "More than one business day": listed from the second business day on.
const BUSINESS_DAYS_WAITING = 2;

export class NoticesService {
  constructor(
    private readonly contracts: ContractNoticeSource,
    private readonly repository: NoticesRepository,
    private readonly now: () => Date,
  ) {}

  async list(): Promise<Notices> {
    const today = businessDate(this.now());
    const [contracts, orders] = await Promise.all([
      this.contracts.listContracts(),
      this.repository.listOrdersWaitingForFinance(),
    ]);

    const contratos = contracts.filter(
      ({ situacao, avisoTratadoEm }) =>
        (situacao === "AVISAR" || situacao === "PRAZO_DE_AVISO_VENCIDO") &&
        avisoTratadoEm === null,
    );
    const pedidos = orders
      .filter(
        ({ aguardandoDesde }) =>
          addBusinessDays(
            businessDate(aguardandoDesde),
            BUSINESS_DAYS_WAITING,
          ) <= today,
      )
      .sort(
        (a, b) =>
          a.aguardandoDesde.getTime() - b.aguardandoDesde.getTime() ||
          a.numero - b.numero,
      )
      .map((order) => ({
        ...order,
        aguardandoDesde: order.aguardandoDesde.toISOString(),
      }));
    return { contratos, pedidos };
  }
}
