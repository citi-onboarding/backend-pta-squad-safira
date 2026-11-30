import { openApiRegistry } from "../../shared/http/openapi.js";
import {
  productPageSchema,
  productSearchQuerySchema,
} from "./products.schemas.js";

openApiRegistry.registerPath({
  method: "get",
  path: "/produtos",
  tags: ["Products"],
  summary: "Search active products to add to an order",
  description:
    "Matches part of the description or the ERP code, ignoring letter case; % and _ are plain characters. Only active products. At most 20 products per page, ordered by description.",
  request: { query: productSearchQuerySchema },
  responses: {
    200: {
      description: "One page of matching active products",
      content: { "application/json": { schema: productPageSchema } },
    },
    400: { description: "Invalid page or search term" },
    401: { description: "No valid session" },
    403: {
      description:
        "The role has no access to products (finance or administrator)",
    },
  },
});
