import type { Database } from "../../shared/database/create-database.js";
import type { ProductListItem } from "./products.schemas.js";
import type {
  ProductSearchCriteria,
  ProductsRepository,
} from "./products.service.js";

export class PrismaProductsRepository implements ProductsRepository {
  constructor(private readonly database: Database) {}

  search(
    _criteria: ProductSearchCriteria,
  ): Promise<{ products: ProductListItem[]; total: number }> {
    return Promise.reject(new Error("Not implemented"));
  }
}
