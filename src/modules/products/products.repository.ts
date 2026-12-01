import { containsIgnoringCase } from "../../shared/database/contains-ignoring-case.js";
import type { Database } from "../../shared/database/create-database.js";
import type { ProductListItem } from "./products.schemas.js";
import type {
  ProductSearchCriteria,
  ProductsRepository,
} from "./products.service.js";

export class PrismaProductsRepository implements ProductsRepository {
  constructor(private readonly database: Database) {}

  async search({ skip, take, texto }: ProductSearchCriteria): Promise<{
    products: ProductListItem[];
    total: number;
  }> {
    const where = {
      ativo: true,
      ...(texto === undefined
        ? {}
        : {
            OR: [
              { descricao: containsIgnoringCase(texto) },
              { codigoErp: containsIgnoringCase(texto) },
            ],
          }),
    };
    const [products, total] = await this.database.$transaction([
      this.database.produto.findMany({
        where,
        select: {
          id: true,
          codigoErp: true,
          descricao: true,
          categoria: true,
          unidade: true,
          precoTabelaCentavos: true,
        },
        orderBy: [{ descricao: "asc" }, { codigoErp: "asc" }],
        skip,
        take,
      }),
      this.database.produto.count({ where }),
    ]);
    return { products, total };
  }
}
