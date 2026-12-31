import compression from "compression";
import express, { type Express } from "express";
import { errorHandler } from "./middleware/error-handler.js";
import { apiRouter, siteRouter } from "./routes.js";
import { rows } from "./lib/db-query.js";
import { requestContext } from "./middleware/request-context.js";
import { requiredSchemaState } from "./lib/schema-check.js";

export function createApp(options: { beforeRoutes?: (app: Express) => void } = {}): Express {
  const app = express();

  // Production is deployed behind one trusted reverse proxy; local requests
  // use their socket address and cannot spoof X-Forwarded-For.
  if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);

  app.use(requestContext);
  app.use(compression({ threshold: 1024 }));
  if (process.env.QLEAVES_STAGING === "1") app.use((_request, response, next) => {
    response.setHeader("X-Robots-Tag", "noindex, nofollow");
    next();
  });
  options.beforeRoutes?.(app);
  app.use(siteRouter);
  app.use(express.json({ limit: "3mb" }));
  app.get("/api/v1/health", (_request, response) => {
    response.json({ status: "ok" });
  });
  app.get("/api/v1/ready", async (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const checkPromise = rows("SELECT 1").then(() => requiredSchemaState());
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Database readiness timeout")), 5000);
      });
      const schema = await Promise.race([checkPromise, timeoutPromise]);
      // Connected is not enough: a database missing a migration would take orders without their safeguards.
      if (schema === "outdated") {
        console.error(JSON.stringify({ level: "error", requestId: response.locals.requestId, endpoint: "/api/v1/ready", event: "schema-outdated" }));
        response.status(503).json({ status: "unavailable", database: "connected", schema: "outdated", error: { code: "SCHEMA_OUTDATED", message: "The database is missing a required migration" } });
        return;
      }
      response.json({ status: "ready", database: "connected", schema: "current" });
    } catch (error) {
      const requestId = typeof response.locals.requestId === "string"
        ? response.locals.requestId
        : undefined;

      console.error(JSON.stringify({
        level: "error",
        requestId,
        endpoint: "/api/v1/ready",
        errorName: error instanceof Error ? error.name : "UnknownError",
      }));

      response.status(503).json({
        status: "unavailable",
        database: "disconnected",
        error: {
          code: "DATABASE_UNAVAILABLE",
          message: "Database connection failed",
          ...(requestId ? { requestId } : {}),
        },
      });
    } finally {
      clearTimeout(timer);
    }
  });
  app.use("/api/v1", apiRouter);
  app.use(errorHandler);

  return app;
}
