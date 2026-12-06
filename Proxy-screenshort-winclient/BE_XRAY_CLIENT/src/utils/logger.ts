import pino from "pino";

/**
 * Standalone logger for use in services (outside Fastify request scope).
 * Routes/controllers should prefer `request.log` / `app.log` for trace_id correlation.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  ...(process.env.NODE_ENV !== "production" && {
    transport: {
      target: "pino-pretty",
      options: { translateTime: "HH:MM:ss Z", ignore: "pid,hostname" },
    },
  }),
});
