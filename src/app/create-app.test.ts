import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { parseEnvironment } from "../shared/config/env.js";
import type { Database } from "../shared/database/create-database.js";
import type { ErpClient } from "../shared/erp/erp-client.service.js";
import * as logging from "../shared/logging/logger.js";
import { createApp, stopSchedulesOf } from "./create-app.js";

const environment = parseEnvironment({
  NODE_ENV: "test",
  SERVER_HOST: "0.0.0.0",
  SERVER_PORT: "3001",
  LOG_LEVEL: "silent",
  CORS_ORIGINS: "http://localhost:5173",
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/test",
  ERP_API_URL: "https://erp.example.com",
  ERP_API_KEY: "erp-test-key",
  SESSION_SECRET: "a-test-secret-that-is-long-enough-for-hs256",
  TRUST_PROXY: "0",
});

const erpClient = {} as ErpClient;

function createDatabaseDouble() {
  return {
    $queryRaw: vi.fn().mockResolvedValue([{ result: 1 }]),
  } as unknown as Database;
}

describe("createApp", () => {
  it("logs the cause of a scheduled churn failure", async () => {
    const error = new Error("Synthetic churn transaction failure");
    const database = Object.assign(createDatabaseDouble(), {
      $transaction: vi.fn().mockRejectedValue(error),
    });
    const logger = logging.createLogger(environment);
    const logError = vi.spyOn(logger, "error");
    vi.spyOn(logging, "createLogger").mockReturnValue(logger);
    vi.useFakeTimers();
    const app = createApp({
      database,
      environment,
      erpClient,
      churnSchedule: { intervalMs: 86_400_000 },
    });

    try {
      await vi.advanceTimersByTimeAsync(0);

      expect(logError).toHaveBeenCalledWith(
        { err: error },
        "Churn calculation failed",
      );
    } finally {
      await stopSchedulesOf(app);
      vi.useRealTimers();
    }
  });

  it("serves liveness, readiness, and OpenAPI", async () => {
    const app = createApp({
      database: createDatabaseDouble(),
      environment,
      erpClient,
    });
    await request(app).get("/health/live").expect(200, { status: "ok" });
    await request(app).get("/health/ready").expect(200, { status: "ready" });
    const contract = await request(app).get("/openapi.json").expect(200);
    expect(contract.body.openapi).toBe("3.1.0");
  });

  it("returns 503 when the database is unavailable", async () => {
    const database = createDatabaseDouble();
    vi.mocked(database.$queryRaw).mockRejectedValueOnce(
      new Error("unavailable"),
    );
    await request(createApp({ database, environment, erpClient }))
      .get("/health/ready")
      .expect(503, { status: "not-ready" });
  });

  it("uses Problem Details for unknown requests", async () => {
    const app = createApp({
      database: createDatabaseDouble(),
      environment,
      erpClient,
    });
    const missing = await request(app).get("/unknown").expect(404);
    expect(missing.body).toMatchObject({ title: "Not Found", status: 404 });
  });

  it("applies security and CORS headers", async () => {
    const response = await request(
      createApp({ database: createDatabaseDouble(), environment, erpClient }),
    )
      .get("/health/live")
      .set("x-request-id", "known-request-id")
      .set("origin", "http://localhost:5173")
      .expect(200);
    expect(response.headers["access-control-allow-origin"]).toBe(
      "http://localhost:5173",
    );
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-request-id"]).toBe("known-request-id");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("lets the portal read the server's clock in the Date header", async () => {
    const response = await request(
      createApp({ database: createDatabaseDouble(), environment, erpClient }),
    )
      .get("/health/live")
      .set("origin", "http://localhost:5173")
      .expect(200);
    expect(response.headers["access-control-expose-headers"]).toBe("Date");
    expect(response.headers.date).toBeDefined();
  });

  it("mounts the authentication routes and documents them", async () => {
    const app = createApp({
      database: createDatabaseDouble(),
      environment,
      erpClient,
    });

    await request(app).get("/auth/me").expect(401);
    await request(app).post("/auth/login").send({}).expect(400);
    const contract = await request(app).get("/openapi.json").expect(200);
    expect(Object.keys(contract.body.paths)).toEqual(
      expect.arrayContaining(["/auth/login", "/auth/logout", "/auth/me"]),
    );
  });

  it("mounts the user management routes and documents them", async () => {
    const app = createApp({
      database: createDatabaseDouble(),
      environment,
      erpClient,
    });

    await request(app).get("/users").expect(401);
    const contract = await request(app).get("/openapi.json").expect(200);
    expect(Object.keys(contract.body.paths)).toEqual(
      expect.arrayContaining([
        "/users",
        "/users/{id}",
        "/users/{id}/redefinir-senha",
      ]),
    );
  });

  it("mounts the triage routes and protects them with session authentication", async () => {
    const app = createApp({
      database: createDatabaseDouble(),
      environment,
      erpClient,
    });
    const response = await request(app).post("/triagem").expect(401);
    expect(response.body).toMatchObject({ status: 401 });
    const contract = await request(app).get("/openapi.json").expect(200);
    expect(Object.keys(contract.body.paths)).toEqual(
      expect.arrayContaining([
        "/triagem",
        "/triagem/{id}",
        "/triagem/{id}/arquivo",
        "/triagem/{id}/cliente",
        "/triagem/{id}/descartar",
      ]),
    );
  });

  it("mounts the synchronization routes and documents them", async () => {
    const app = createApp({
      database: createDatabaseDouble(),
      environment,
      erpClient,
    });

    await request(app).get("/sync/status").expect(401);
    await request(app).post("/sync/clientes/C001").expect(401);
    const contract = await request(app).get("/openapi.json").expect(200);
    expect(Object.keys(contract.body.paths)).toEqual(
      expect.arrayContaining(["/sync/status", "/sync/clientes/{codigo}"]),
    );
  });

  describe("sign-in limit by client address", () => {
    const credentials = { email: "nobody@distrilux.test", senha: "wrong" };

    function createLimitedApp(trustedProxies: number) {
      const database = {
        ...createDatabaseDouble(),
        usuario: { findUnique: vi.fn().mockResolvedValue(null) },
      } as unknown as Database;
      return createApp({
        database,
        environment: { ...environment, TRUST_PROXY: trustedProxies },
        erpClient,
        signInAttemptsPerMinute: 1,
      });
    }

    function signIn(app: ReturnType<typeof createApp>, forwardedFor: string) {
      return request(app)
        .post("/auth/login")
        .set("x-forwarded-for", forwardedFor)
        .send(credentials);
    }

    it("gives each client behind a trusted proxy its own limit", async () => {
      const app = createLimitedApp(1);

      await signIn(app, "203.0.113.1").expect(401);
      await signIn(app, "203.0.113.1").expect(429);
      await signIn(app, "203.0.113.2").expect(401);
    });

    it("ignores the forwarded address when no proxy is trusted", async () => {
      const app = createLimitedApp(0);

      await signIn(app, "203.0.113.1").expect(401);
      await signIn(app, "203.0.113.2").expect(429);
    });
  });
});
