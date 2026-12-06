import Fastify from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";

import swaggerPlugin from "./plugins/swagger";
import mongoPlugin from "./plugins/mongo";
import apiKeyPlugin from "./plugins/apiKey";
import installRoutes from "./routers/install.route";
import userRoutes from "./routers/user.route";
import healthRoutes from "./routers/health.route";
import blocklistRoutes from "./routers/blocklist.route";

export function buildApp() {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL || "info",
      // Pretty print only in development
      ...(process.env.NODE_ENV !== "production" && {
        transport: {
          target: "pino-pretty",
          options: { translateTime: "HH:MM:ss Z", ignore: "pid,hostname" },
        },
      }),
    },
  });

  // Rate limit — 100 req/min per IP (before api key plugin so auth failures
  // still count toward the limit and DoS attempts can't brute-force the key)
  app.register(rateLimit, {
    max: Number(process.env.RATE_LIMIT_MAX) || 100,
    timeWindow: process.env.RATE_LIMIT_WINDOW || "1 minute",
    allowList: (req: any) => {
      // Skip rate limit for internal calls from BE_PROXY (authed via apiKey)
      return req.url.startsWith("/health");
    },
  });

  // plugins
  app.register(cors, {
    origin: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  });
  app.register(swaggerPlugin);
  app.register(mongoPlugin, {
    uri: process.env.MONGO_URI!,
  });
  app.register(apiKeyPlugin);

  // routes
  app.register(installRoutes);
  app.register(userRoutes);
  app.register(healthRoutes);
  app.register(blocklistRoutes);

  app.ready((err) => {
    if (err) {
      app.log.error(err);
      process.exit(1);
    }
  });

  return app;
}
