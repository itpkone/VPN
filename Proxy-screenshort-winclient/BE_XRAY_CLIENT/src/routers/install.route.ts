import { FastifyInstance } from "fastify";
import * as ctrl from "../controllers/install.controller";

const installBodySchema = {
  type: "object",
  required: ["domain"],
  properties: {
    domain: { type: "string", description: "Server domain for TLS cert" },
    email: { type: "string", description: "Email for Let's Encrypt (optional)" },
    port: { type: "number", default: 8443, description: "Proxy listen port" },
  },
};

export default async function (app: FastifyInstance) {
  app.post("/install", { schema: { body: installBodySchema } }, ctrl.install);

  app.get("/install/status", ctrl.status);

  app.get("/status", ctrl.status);

  app.delete("/delete", ctrl.remove);
}
