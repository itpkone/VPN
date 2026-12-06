import { FastifyInstance } from "fastify";
import {
  getBlocklist,
  addDomains,
  setDomains,
  removeDomains,
  clearBlocklist,
} from "../controllers/blocklist.controller";
import {
  addDomainsSchema,
  setDomainsSchema,
  removeDomainsSchema,
  getBlocklistSchema,
} from "../schema/blocklist.schema";

export default async function blocklistRoutes(app: FastifyInstance) {
  // GET /blocklist — list all blocked domains
  app.get("/blocklist", { schema: getBlocklistSchema }, getBlocklist);

  // POST /blocklist — add domains (multi)
  app.post("/blocklist", { schema: addDomainsSchema }, addDomains);

  // PUT /blocklist — replace entire list (allow empty array)
  app.put("/blocklist", { schema: setDomainsSchema }, setDomains);

  // DELETE /blocklist — remove specific domains
  app.delete("/blocklist", { schema: removeDomainsSchema }, removeDomains);

  // DELETE /blocklist/all — clear everything
  app.delete("/blocklist/all", clearBlocklist);
}
