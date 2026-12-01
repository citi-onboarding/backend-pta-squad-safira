import { z } from "../../shared/http/openapi-zod.js";

// Each search page has at most this many products (task BACK-06).
export const PRODUCT_PAGE_SIZE = 20 as const;
// 200,000 products at 20 per page, far above the DistriLux catalog. Keeps
// absurd page numbers from reaching the database.
export const PRODUCT_MAX_PAGE = 10_000 as const;

export const productSearchQuerySchema = z.strictObject({
  busca: z.string().trim().max(100).optional().openapi({
    description:
      "Part of the description or the ERP code. Empty returns every active product.",
    example: "cabo flex",
  }),
  pagina: z.coerce
    .number()
    .int()
    .min(1)
    .max(PRODUCT_MAX_PAGE)
    .default(1)
    .openapi({
      description: `Page number, from 1 to ${String(PRODUCT_MAX_PAGE)}.`,
      example: 1,
    }),
});

export const productListItemSchema = z
  .strictObject({
    id: z.uuid(),
    codigoErp: z.string().openapi({ example: "P9001" }),
    descricao: z.string(),
    categoria: z.string(),
    unidade: z.string().openapi({ example: "rolo" }),
    precoTabelaCentavos: z.int().min(0).openapi({
      description: "Table price in cents (RN-13).",
      example: 28_990,
    }),
  })
  .openapi("ProductListItem");

export const productPageSchema = z
  .strictObject({
    itens: z.array(productListItemSchema),
    total: z.int().min(0).openapi({
      description: "Number of active products that match the search.",
    }),
    pagina: z.int().min(1),
    tamanhoPagina: z.literal(PRODUCT_PAGE_SIZE),
  })
  .openapi("ProductPage");

export type ProductSearchQuery = z.infer<typeof productSearchQuerySchema>;
export type ProductListItem = z.infer<typeof productListItemSchema>;
export type ProductPage = z.infer<typeof productPageSchema>;
