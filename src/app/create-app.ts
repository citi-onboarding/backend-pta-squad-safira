import { randomUUID } from "node:crypto";

import Anthropic from "@anthropic-ai/sdk";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import type { Express } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";

import { PrismaAuthRepository } from "../modules/auth/auth.repository.js";
import { createAuthRouter } from "../modules/auth/auth.router.js";
import { PrismaChurnRepository } from "../modules/churn/churn.repository.js";
import { recalculateChurnRisk } from "../modules/churn/churn.service.js";
import { PrismaContractsRepository } from "../modules/contracts/contracts.repository.js";
import { createContractsRouter } from "../modules/contracts/contracts.router.js";
import { ContractsService } from "../modules/contracts/contracts.service.js";
import { PrismaNoticesRepository } from "../modules/notices/notices.repository.js";
import { createNoticesRouter } from "../modules/notices/notices.router.js";
import { NoticesService } from "../modules/notices/notices.service.js";
import { PrismaCustomersRepository } from "../modules/customers/customers.repository.js";
import { createCustomersRouter } from "../modules/customers/customers.router.js";
import { CustomersService } from "../modules/customers/customers.service.js";
import { PrismaDashboardRepository } from "../modules/dashboard/dashboard.repository.js";
import { createDashboardRouter } from "../modules/dashboard/dashboard.router.js";
import { DashboardService } from "../modules/dashboard/dashboard.service.js";
import { PrismaChurnRiskRepository } from "../modules/risk/risk.repository.js";
import { createRiskRouter } from "../modules/risk/risk.router.js";
import { ChurnRiskService } from "../modules/risk/risk.service.js";
import { AuthService } from "../modules/auth/auth.service.js";
import { PrismaOrdersRepository } from "../modules/orders/orders.repository.js";
import { createOrdersRouter } from "../modules/orders/orders.router.js";
import { OrdersService } from "../modules/orders/orders.service.js";
import { PrismaProductsRepository } from "../modules/products/products.repository.js";
import { createProductsRouter } from "../modules/products/products.router.js";
import { ProductsService } from "../modules/products/products.service.js";
import { PrismaSubstitutionsRepository } from "../modules/substitutions/substitutions.repository.js";
import { createSubstitutionsRouter } from "../modules/substitutions/substitutions.router.js";
import { SubstitutionsService } from "../modules/substitutions/substitutions.service.js";
import { PrismaSyncRepository } from "../modules/sync/sync.repository.js";
import { createSyncRouter } from "../modules/sync/sync.router.js";
import { SyncService } from "../modules/sync/sync.service.js";
import { createDocumentStorage } from "../modules/triage/document-storage.js";
import { PrismaTriageRepository } from "../modules/triage/triage.repository.js";
import { createTriageRouter } from "../modules/triage/triage.router.js";
import { createTriageService } from "../modules/triage/triage.service.js";
import type { TriageModelClient } from "../modules/triage/triage-agent.js";
import { PrismaUsersRepository } from "../modules/users/users.repository.js";
import { createUsersRouter } from "../modules/users/users.router.js";
import { UsersService } from "../modules/users/users.service.js";
import { churnModel } from "../shared/churn/score.js";
import type { Environment } from "../shared/config/env.js";
import type { Database } from "../shared/database/create-database.js";
import type { ErpClient } from "../shared/erp/erp-client.service.js";
import { createOpenApiDocument } from "../shared/http/openapi.js";
import { notFoundHandler, problemHandler } from "../shared/http/problem.js";
import { createAuthenticate } from "../shared/http/require-role.js";
import { loggableError } from "../shared/logging/loggable-error.js";
import { createLogger } from "../shared/logging/logger.js";
import {
  serializeRequest,
  serializeResponse,
} from "../shared/logging/request-serializer.js";
import {
  type Schedule,
  startSchedule,
} from "../shared/schedule/start-schedule.js";
import { hashPassword, verifyPassword } from "../shared/security/password.js";

const appSchedules = new WeakMap<Express, Schedule[]>();

export async function stopSchedulesOf(app: Express): Promise<void> {
  await Promise.all(
    appSchedules.get(app)?.map((schedule) => schedule.stop()) ?? [],
  );
}

interface CreateAppOptions {
  /** Injected for upcoming synchronizers and order submission routes. */
  database: Database;
  environment: Environment;
  erpClient: ErpClient;
  signInAttemptsPerMinute?: number | undefined;
  /** Starts the ERP synchronization schedule; left out in tests. */
  syncSchedule?: { intervalMs: number } | undefined;
  churnSchedule?: { intervalMs: number } | undefined;
  triageModelClient?: TriageModelClient | null;
}

export function createApp({
  database,
  environment,
  signInAttemptsPerMinute,
  erpClient,
  syncSchedule,
  churnSchedule,
  triageModelClient,
}: CreateAppOptions): Express {
  const app = express();
  const logger = createLogger(environment);
  const openApiDocument = createOpenApiDocument();

  app.disable("x-powered-by");
  // Number of reverse proxies in front of the API. The sign-in limit counts
  // the client address, which is read from X-Forwarded-For only behind them.
  app.set("trust proxy", environment.TRUST_PROXY);
  app.use(helmet());
  app.use(
    pinoHttp({
      logger,
      genReqId: (request, response) => {
        const requestId =
          request.headers["x-request-id"]?.toString() ?? randomUUID();
        response.setHeader("x-request-id", requestId);
        return requestId;
      },
      serializers: {
        req: serializeRequest,
        res: serializeResponse,
      },
    }),
  );
  app.use(
    cors({
      credentials: true,
      // The portal measures how far its clock is from the server's.
      exposedHeaders: ["Date"],
      origin(origin, callback) {
        callback(null, !origin || environment.corsOrigins.includes(origin));
      },
    }),
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  if (environment.NODE_ENV !== "test") {
    app.use(
      rateLimit({
        windowMs: 60_000,
        limit: 100,
        standardHeaders: "draft-8",
        legacyHeaders: false,
      }),
    );
  }

  app.get("/health/live", (_request, response) =>
    response.json({ status: "ok" }),
  );
  app.get("/health/ready", async (_request, response) => {
    try {
      await database.$queryRaw`SELECT 1`;
      response.json({ status: "ready" });
    } catch {
      response.status(503).json({ status: "not-ready" });
    }
  });
  app.get("/openapi.json", (_request, response) =>
    response.json(openApiDocument),
  );
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument));

  const secureCookie = environment.NODE_ENV === "production";
  const authRepository = new PrismaAuthRepository(database);
  const authenticate = createAuthenticate({
    secret: environment.SESSION_SECRET,
    secureCookie,
    findUserById: (id) => authRepository.findSessionUser(id),
  });
  app.use(
    "/auth",
    createAuthRouter({
      authService: new AuthService(authRepository, verifyPassword),
      authenticate,
      sessionSecret: environment.SESSION_SECRET,
      secureCookie,
      signInAttemptsPerMinute,
    }),
  );
  app.use(
    "/users",
    createUsersRouter({
      usersService: new UsersService(
        new PrismaUsersRepository(database),
        hashPassword,
      ),
      authenticate,
    }),
  );
  app.use(
    "/clientes",
    createCustomersRouter({
      customersService: new CustomersService(
        new PrismaCustomersRepository(database),
        () => new Date(),
      ),
      authenticate,
    }),
  );
  app.use(
    "/produtos",
    createProductsRouter({
      productsService: new ProductsService(
        new PrismaProductsRepository(database),
      ),
      authenticate,
    }),
  );
  app.use(
    "/pedidos",
    createOrdersRouter({
      ordersService: new OrdersService(
        new PrismaOrdersRepository(database),
        () => new Date(),
        erpClient,
        logger,
        (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      ),
      authenticate,
    }),
  );
  app.use(
    "/painel",
    createDashboardRouter({
      dashboardService: new DashboardService(
        new PrismaDashboardRepository(database),
        () => new Date(),
      ),
      authenticate,
    }),
  );
  app.use(
    "/clientes-em-risco",
    createRiskRouter({
      riskService: new ChurnRiskService(
        new PrismaChurnRiskRepository(database),
        () => new Date(),
      ),
      authenticate,
    }),
  );
  const contractsService = new ContractsService(
    new PrismaContractsRepository(database),
    () => new Date(),
  );
  app.use(
    "/contratos",
    createContractsRouter({ contractsService, authenticate }),
  );
  // E03: the notices read the contracts through the same service, so they
  // share its clock, its status rules, and its order.
  app.use(
    "/avisos",
    createNoticesRouter({
      noticesService: new NoticesService(
        {
          listContracts: async () =>
            (await contractsService.list({})).contratos,
        },
        new PrismaNoticesRepository(database),
        () => new Date(),
      ),
      authenticate,
    }),
  );
  app.use(
    "/substituicoes",
    createSubstitutionsRouter({
      substitutionsService: new SubstitutionsService(
        new PrismaSubstitutionsRepository(database),
        () => new Date(),
      ),
      authenticate,
    }),
  );
  const triageClient =
    triageModelClient === undefined
      ? environment.ANTHROPIC_API_KEY
        ? new Anthropic({ apiKey: environment.ANTHROPIC_API_KEY })
        : null
      : triageModelClient;
  const triageRepository = new PrismaTriageRepository(database);
  app.use(
    "/triagem",
    createTriageRouter({
      triageService: createTriageService({
        repository: triageRepository,
        orderData: triageRepository,
        storage: createDocumentStorage(environment.UPLOADS_DIR),
        client: triageClient,
        model: environment.TRIAGE_MODEL,
        fallbackModel: environment.TRIAGE_FALLBACK_MODEL,
        logger,
      }),
      authenticate,
    }),
  );
  const syncService = new SyncService({
    erpClient,
    repository: new PrismaSyncRepository(database),
    logger,
  });
  app.use("/sync", createSyncRouter({ syncService, authenticate }));
  app.use(notFoundHandler);
  app.use(problemHandler);

  const schedules: Schedule[] = [];
  let syncInProgress: Promise<unknown> | undefined;
  if (syncSchedule) {
    schedules.push(
      startSchedule({
        run: () => {
          const run = syncService.runOnce().finally(() => {
            if (syncInProgress === run) syncInProgress = undefined;
          });
          syncInProgress ??= run;
          return run;
        },
        intervalMs: syncSchedule.intervalMs,
        onError: (error) => {
          logger.error(
            { err: loggableError(error) },
            "ERP synchronization run failed",
          );
        },
      }),
    );
  }
  if (churnSchedule) {
    const repository = new PrismaChurnRepository(database);
    schedules.push(
      startSchedule({
        run: async () => {
          await syncInProgress?.catch(() => undefined);
          return recalculateChurnRisk({
            repository,
            model: churnModel,
            logger,
          });
        },
        intervalMs: churnSchedule.intervalMs,
        retry: {
          delayMs: 5 * 60_000,
          maxAttempts: 6,
          shouldRetry: (result) =>
            result.status === "incomplete-coverage" &&
            (result.reason === "receivable-sync-in-progress" ||
              result.reason === "receivable-sync-changed"),
        },
        onError: (error) => {
          logger.error(
            { err: loggableError(error) },
            "Churn calculation failed",
          );
        },
      }),
    );
  }
  appSchedules.set(app, schedules);

  return app;
}
