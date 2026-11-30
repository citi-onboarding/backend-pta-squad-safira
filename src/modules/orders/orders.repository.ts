import type { CreditReceivable } from "../../shared/credit/available-credit.js";
import type { Database } from "../../shared/database/create-database.js";
import type {
  OrderClientRecord,
  OrderProductRecord,
  OrderRecord,
  OrdersRepository,
  PortfolioFilter,
  ReplaceItemsInput,
} from "./orders.service.js";

const notImplemented = () => Promise.reject(new Error("Not implemented"));

export class PrismaOrdersRepository implements OrdersRepository {
  constructor(private readonly database: Database) {}

  findClient(
    _id: string,
    _filter: PortfolioFilter,
  ): Promise<OrderClientRecord | null> {
    return notImplemented();
  }

  findOrCreateDraft(
    _clienteId: string,
    _usuarioId: string,
  ): Promise<{ id: string; created: boolean }> {
    return notImplemented();
  }

  findOrder(_id: string): Promise<OrderRecord | null> {
    return notImplemented();
  }

  findProducts(_ids: string[]): Promise<OrderProductRecord[]> {
    return notImplemented();
  }

  replaceItems(
    _input: ReplaceItemsInput,
  ): Promise<"replaced" | "not-editable"> {
    return notImplemented();
  }

  findUnpaidReceivables(_clienteId: string): Promise<CreditReceivable[]> {
    return notImplemented();
  }

  findSalespersonName(_codigoVendedor: string): Promise<string | null> {
    return notImplemented();
  }
}
