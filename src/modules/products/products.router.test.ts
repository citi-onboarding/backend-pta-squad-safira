import cookieParser from "cookie-parser";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import type { Papel } from "../../shared/database/generated/enums.js";
import { problemHandler } from "../../shared/http/problem.js";
import {
  createAuthenticate,
  SESSION_COOKIE_NAME,
} from "../../shared/http/require-role.js";
import { createSessionToken } from "../../shared/security/session-token.js";
import { createProductsRouter } from "./products.router.js";
import type { ProductPage } from "./products.schemas.js";
import type { ProductsService } from "./products.service.js";

const secret = "a-test-secret-that-is-long-enough-for-hs256";
const signedInUserId = "0b6f1c2a-3d4e-4f5a-8b9c-0d1e2f3a4b5c";

const page: ProductPage = {
  itens: [
    {
      id: "7b2e4d3f-9c8e-4f6a-8b1c-2d3e4f5a0001",
      codigoErp: "P9001",
      descricao: "Cabo flexível 2,5 mm² 100 m",
      categoria: "Cabos",
      unidade: "rolo",
      precoTabelaCentavos: 28_990,
    },
  ],
  total: 1,
  pagina: 1,
  tamanhoPagina: 20,
};

function createTestApp(signedInRole: Papel = "VENDEDOR") {
  const productsService = { search: vi.fn().mockResolvedValue(page) };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    "/produtos",
    createProductsRouter({
      productsService: productsService as unknown as ProductsService,
      authenticate: createAuthenticate({
        secret,
        secureCookie: false,
        findUserById: () =>
          Promise.resolve({
            id: signedInUserId,
            nome: "Patrícia",
            papel: signedInRole,
            ativo: true,
            codigoVendedor:
              signedInRole === "VENDEDOR" ? "Patrícia Lins" : null,
            codigosVendedor:
              signedInRole === "VENDEDOR" ? ["Patrícia Lins"] : [],
          }),
      }),
    }),
  );
  app.use(problemHandler);
  return { app, productsService };
}

async function sessionCookie(): Promise<string> {
  const token = await createSessionToken({ userId: signedInUserId, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe("GET /produtos", () => {
  it("responds 401 without a session", async () => {
    const { app } = createTestApp();

    await request(app).get("/produtos").expect(401);
  });

  it.each<Papel>(["FINANCEIRO", "ADMINISTRADOR"])(
    "responds 403 to %s",
    async (papel) => {
      const { app, productsService } = createTestApp(papel);

      await request(app)
        .get("/produtos")
        .set("Cookie", await sessionCookie())
        .expect(403);
      expect(productsService.search).not.toHaveBeenCalled();
    },
  );

  it.each<Papel>(["VENDEDOR", "GERENTE"])(
    "responds 200 with the page to %s",
    async (papel) => {
      const { app, productsService } = createTestApp(papel);

      const response = await request(app)
        .get("/produtos")
        .query({ busca: "cabo", pagina: "2" })
        .set("Cookie", await sessionCookie())
        .expect(200);

      expect(response.body).toEqual(page);
      expect(productsService.search).toHaveBeenCalledWith({
        busca: "cabo",
        pagina: 2,
      });
    },
  );

  it.each([
    { pagina: "0" },
    { pagina: "-1" },
    { pagina: "abc" },
    { busca: "x".repeat(101) },
  ])("responds 400 to %o", async (query) => {
    const { app, productsService } = createTestApp();

    await request(app)
      .get("/produtos")
      .query(query)
      .set("Cookie", await sessionCookie())
      .expect(400);
    expect(productsService.search).not.toHaveBeenCalled();
  });
});
