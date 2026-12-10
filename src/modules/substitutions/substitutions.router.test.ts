import cookieParser from "cookie-parser";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import type { Papel } from "../../shared/database/generated/enums.js";
import { problemHandler } from "../../shared/http/problem.js";
import {
  createAuthenticate,
  SESSION_COOKIE_NAME,
} from "../../shared/http/require-role.js";
import { createSessionToken } from "../../shared/security/session-token.js";
import { createSubstitutionsRouter } from "./substitutions.router.js";
import { substitutionProblemSchema } from "./substitutions.schemas.js";
import { SubstitutionsService } from "./substitutions.service.js";
import {
  InMemorySubstitutionsRepository,
  juliana,
  manager,
  patricia,
} from "./substitutions-test-doubles.js";

const secret = "a-test-secret-that-is-long-enough-for-hs256";
const at = new Date("2026-12-10T15:00:00Z");

const valid = {
  vendedorId: patricia.id,
  substitutoId: juliana.id,
  inicio: "2026-12-14",
  fim: "2026-12-18",
};

function createTestApp(papel: Papel = "GERENTE") {
  const repository = new InMemorySubstitutionsRepository();
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use((req, _res, next) => {
    req.id = "request-1";
    next();
  });
  app.use(
    "/substituicoes",
    createSubstitutionsRouter({
      substitutionsService: new SubstitutionsService(repository, () => at),
      authenticate: createAuthenticate({
        secret,
        secureCookie: false,
        findUserById: () =>
          Promise.resolve({
            id: manager.id,
            nome: manager.nome,
            papel,
            ativo: true,
            codigoVendedor: null,
            codigosVendedor: [],
          }),
      }),
    }),
  );
  app.use(problemHandler);
  return { app, repository };
}

async function cookie(): Promise<string> {
  const token = await createSessionToken({ userId: manager.id, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

const id = "019a0000-0000-7000-8000-000000000200";
const routes = [
  ["get", "/substituicoes"],
  ["get", "/substituicoes/vendedores"],
  ["post", "/substituicoes"],
  ["post", `/substituicoes/${id}/encerrar`],
] as const;

describe("access to the substitutions", () => {
  it.each(routes)(
    "responds 401 to %s %s without a session",
    async (m, path) => {
      const { app } = createTestApp();

      await request(app)[m](path).expect(401);
    },
  );

  it.each(
    (["VENDEDOR", "FINANCEIRO", "ADMINISTRADOR"] as const).flatMap((role) =>
      routes.map(([method, path]) => [role, method, path] as const),
    ),
  )("responds 403 to %s on %s %s", async (role, method, path) => {
    const { app, repository } = createTestApp(role);
    repository.add(patricia, juliana, "2026-12-14", "2026-12-18");

    const call = request(app)[method](path);

    await call
      .set("Cookie", await cookie())
      .send(valid)
      .expect(403);
    expect(repository.rows).toHaveLength(1);
    expect(repository.rows[0]?.encerradaEm).toBeNull();
  });
});

describe("substitution routes of the sales manager", () => {
  it("creates, lists, and ends a substitution", async () => {
    const { app } = createTestApp();
    const session = await cookie();

    const created = await request(app)
      .post("/substituicoes")
      .set("Cookie", session)
      .send(valid)
      .expect(201);
    const listed = await request(app)
      .get("/substituicoes")
      .set("Cookie", session)
      .expect(200);
    expect(listed.body.itens).toEqual([created.body]);

    await request(app)
      .post(`/substituicoes/${String(created.body.id)}/encerrar`)
      .set("Cookie", session)
      .expect(204);
    const after = await request(app)
      .get("/substituicoes")
      .set("Cookie", session)
      .expect(200);
    expect(after.body).toEqual({ itens: [] });
  });

  it("lists the salespeople", async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .get("/substituicoes/vendedores")
      .set("Cookie", await cookie())
      .expect(200);

    expect(response.body).toHaveLength(3);
  });

  it("responds 400 to an invalid body or id", async () => {
    const { app } = createTestApp();
    const session = await cookie();

    await request(app)
      .post("/substituicoes")
      .set("Cookie", session)
      .send({ ...valid, extra: true })
      .expect(400);
    await request(app)
      .post("/substituicoes/1/encerrar")
      .set("Cookie", session)
      .expect(400);
  });

  it.each([
    [422, "VENDEDOR_INVALIDO", { vendedorId: manager.id }],
    [422, "MESMO_VENDEDOR", { substitutoId: patricia.id }],
    [422, "PERIODO_INVALIDO", { fim: "2026-12-13" }],
    [409, "SUBSTITUICAO_SOBREPOSTA", { inicio: "2026-12-18" }],
  ])("responds %i with %s", async (status, codigo, change) => {
    const { app, repository } = createTestApp();
    if (status === 409) {
      repository.add(patricia, juliana, "2026-12-14", "2026-12-18");
    }

    const response = await request(app)
      .post("/substituicoes")
      .set("Cookie", await cookie())
      .send({ ...valid, fim: "2026-12-18", ...change })
      .expect(status);

    expect(substitutionProblemSchema.parse(response.body).codigo).toBe(codigo);
  });

  it("responds 404 and 409 when ending", async () => {
    const { app, repository } = createTestApp();
    const session = await cookie();

    await request(app)
      .post(`/substituicoes/${id}/encerrar`)
      .set("Cookie", session)
      .expect(404);

    const row = repository.add(patricia, juliana, "2026-12-01", "2026-12-09");
    const response = await request(app)
      .post(`/substituicoes/${row.id}/encerrar`)
      .set("Cookie", session)
      .expect(409);
    expect(response.body.codigo).toBe("SUBSTITUICAO_ENCERRADA");
  });
});
