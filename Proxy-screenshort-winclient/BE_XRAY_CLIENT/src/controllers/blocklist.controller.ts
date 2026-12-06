import { FastifyRequest, FastifyReply } from "fastify";
import { BlocklistModel } from "../models/blocklist.model";
import { syncBlocklistToXray } from "../services/xray.service";

function sanitizeDomain(raw: string): string | null {
  let d = raw.trim().toLowerCase();
  // strip wildcard prefix
  d = d.replace(/^\*\./, "");
  // strip protocol
  d = d.replace(/^[a-z][a-z0-9+\-.]*:\/\//, "");
  // strip www.
  d = d.replace(/^www\./, "");
  // strip path, query, fragment
  d = d.replace(/[/?#].*$/, "");
  // strip port
  d = d.replace(/:\d+$/, "");
  // validate: must have at least one dot, no spaces
  if (!d || !d.includes(".") || /\s/.test(d)) return null;
  return d;
}

// GET /blocklist — get all blocked domains
export async function getBlocklist(req: FastifyRequest, reply: FastifyReply) {
  const doc = await BlocklistModel.findOne().lean();
  const domains = doc?.domains || [];
  return reply.send({ total: domains.length, domains });
}

// POST /blocklist — add domains to blocklist (array of strings)
export async function addDomains(
  req: FastifyRequest<{ Body: { domains: string[] } }>,
  reply: FastifyReply
) {
  const { domains } = req.body;

  const normalized = [...new Set(domains.map(sanitizeDomain).filter((d): d is string => d !== null))];

  // Upsert: add to set (no duplicates)
  await BlocklistModel.findOneAndUpdate(
    {},
    { $addToSet: { domains: { $each: normalized } } },
    { upsert: true, new: true }
  );

  await syncBlocklistToXray();

  const doc = await BlocklistModel.findOne().lean();
  return reply.send({
    total: doc?.domains.length || 0,
    added: normalized,
    domains: doc?.domains || [],
  });
}

// PUT /blocklist — replace entire blocklist
export async function setDomains(
  req: FastifyRequest<{ Body: { domains: string[] } }>,
  reply: FastifyReply
) {
  const { domains } = req.body;
  const normalized = [...new Set(domains.map(sanitizeDomain).filter((d): d is string => d !== null))];

  await BlocklistModel.findOneAndUpdate(
    {},
    { $set: { domains: normalized } },
    { upsert: true, new: true }
  );

  await syncBlocklistToXray();

  return reply.send({ total: normalized.length, domains: normalized });
}

// DELETE /blocklist — remove specific domains from blocklist
export async function removeDomains(
  req: FastifyRequest<{ Body: { domains: string[] } }>,
  reply: FastifyReply
) {
  const { domains } = req.body;
  const normalized = domains.map(sanitizeDomain).filter((d): d is string => d !== null);

  await BlocklistModel.findOneAndUpdate(
    {},
    { $pull: { domains: { $in: normalized } } }
  );

  await syncBlocklistToXray();

  const doc = await BlocklistModel.findOne().lean();
  return reply.send({
    total: doc?.domains.length || 0,
    removed: normalized,
    domains: doc?.domains || [],
  });
}

// DELETE /blocklist/all — clear entire blocklist
export async function clearBlocklist(req: FastifyRequest, reply: FastifyReply) {
  await BlocklistModel.findOneAndUpdate({}, { $set: { domains: [] } });
  await syncBlocklistToXray();
  return reply.send({ total: 0, domains: [] });
}
