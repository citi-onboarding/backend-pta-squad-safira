import { PRODUCT_PAGE_SIZE } from "./products.schemas.js";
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

  async search(query: ProductSearchQuery): Promise<ProductPage> {
    const criteria: ProductSearchCriteria = {
      skip: (query.pagina - 1) * PRODUCT_PAGE_SIZE,
      take: PRODUCT_PAGE_SIZE,
    };
    const term = query.busca?.trim() ?? "";
    if (term !== "") {
      criteria.texto = term;
    }

    const { products, total } = await this.repository.search(criteria);
    return {
      itens: products,
      total,
      pagina: query.pagina,
      tamanhoPagina: PRODUCT_PAGE_SIZE,
    };
  }
}
