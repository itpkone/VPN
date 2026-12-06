import { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import fp from "fastify-plugin";
import { timingSafeEqual } from "crypto";

const PUBLIC_PREFIXES = ["/health"];

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

async function apiKeyPlugin(app: FastifyInstance) {
  const expected = process.env.API_KEY;

  if (!expected) {
    app.log.error("API_KEY not set — refusing to start (set API_KEY in env)");
    throw new Error("API_KEY env var is required");
  }

  app.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
    if (PUBLIC_PREFIXES.some((p) => req.url.startsWith(p))) return;
    if (req.method === "OPTIONS") return;

    const key = req.headers["x-api-key"];
    if (typeof key !== "string" || !safeEqual(key, expected)) {
      reply.code(401).send({ error: "Invalid or missing API key" });
    }
  });
}

export default fp(apiKeyPlugin);
