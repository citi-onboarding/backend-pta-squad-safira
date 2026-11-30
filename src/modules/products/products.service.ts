import type {
  ProductListItem,
  ProductPage,
  ProductSearchQuery,
} from "./products.schemas.js";

export interface ProductSearchCriteria {
  skip: number;
  take: number;
  /** Matched against part of the description and of the ERP code. */
  texto?: string | undefined;
}

export interface ProductsRepository {
  /** Active products only, ordered by description and then ERP code. */
  search(
    criteria: ProductSearchCriteria,
  ): Promise<{ products: ProductListItem[]; total: number }>;
}

export class ProductsService {
  constructor(private readonly repository: ProductsRepository) {}

  search(_query: ProductSearchQuery): Promise<ProductPage> {
    return Promise.reject(new Error("Not implemented"));
  }
}
