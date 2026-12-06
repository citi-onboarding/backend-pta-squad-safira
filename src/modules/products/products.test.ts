import { describe, expect, it, vi } from "vitest";

import type { ProductListItem } from "./products.schemas.js";
import type { ProductsRepository } from "./products.service.js";
import { ProductsService } from "./products.service.js";

const cabo: ProductListItem = {
  id: "7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a0001",
  codigoErp: "P9001",
  descricao: "Cabo flexível 2,5 mm² 100 m",
  categoria: "Cabos",
  unidade: "rolo",
  precoTabelaCentavos: 28_990,
};

function setup(total = 1) {
  const repository = {
    search: vi.fn<ProductsRepository["search"]>().mockResolvedValue({
      products: [cabo],
      total,
    }),
  };
  return { repository, service: new ProductsService(repository) };
}

describe("product search", () => {
  it("searches the trimmed term on the first page of 20", async () => {
    const { repository, service } = setup();

    const page = await service.search({ busca: "  cabo flex ", pagina: 1 });

    expect(repository.search).toHaveBeenCalledWith({
      texto: "cabo flex",
      skip: 0,
      take: 20,
    });
    expect(page).toEqual({
      itens: [cabo],
      total: 1,
      pagina: 1,
      tamanhoPagina: 20,
    });
  });

  it("lists every active product without a term", async () => {
    const { repository, service } = setup();

    await service.search({ busca: "   ", pagina: 1 });
    await service.search({ pagina: 1 });

    expect(repository.search).toHaveBeenNthCalledWith(1, { skip: 0, take: 20 });
    expect(repository.search).toHaveBeenNthCalledWith(2, { skip: 0, take: 20 });
  });

  it("skips the products of the previous pages", async () => {
    const { repository, service } = setup(21);

    const page = await service.search({ pagina: 2 });

    expect(repository.search).toHaveBeenCalledWith({ skip: 20, take: 20 });
    expect(page).toMatchObject({ pagina: 2, total: 21, tamanhoPagina: 20 });
  });
});
