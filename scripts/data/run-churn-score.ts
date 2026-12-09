import "dotenv/config";

import { PrismaChurnRepository } from "../../src/modules/churn/churn.repository.js";
import { recalculateChurnRisk } from "../../src/modules/churn/churn.service.js";
import { churnModel } from "../../src/shared/churn/score.js";
import { env } from "../../src/shared/config/env.js";
import { createDatabase } from "../../src/shared/database/create-database.js";
import { loggableError } from "../../src/shared/logging/loggable-error.js";
import { createLogger } from "../../src/shared/logging/logger.js";

const logger = createLogger(env);
const database = createDatabase();
try {
  const result = await recalculateChurnRisk({
    repository: new PrismaChurnRepository(database),
    model: churnModel,
    logger,
  });
  if (result.status === "incomplete-coverage") process.exitCode = 1;
} catch (error) {
  logger.error({ err: loggableError(error) }, "Churn calculation failed");
  process.exitCode = 1;
} finally {
  await database.$disconnect();
}
