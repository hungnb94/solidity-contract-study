import { createLogger } from "./logger.js";
import { createRuntime } from "./runtime.js";

const logger = createLogger();

try {
  const runtime = await createRuntime(process.env, logger);
  const { port } = await runtime.start();
  logger.info("listening", { port });

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info("stopping", { signal });
    try {
      await runtime.close();
    } catch (error) {
      logger.error("stop_failed", { error });
      process.exitCode = 1;
    }
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
} catch (error) {
  logger.error("startup_failed", { error });
  process.exitCode = 1;
}
