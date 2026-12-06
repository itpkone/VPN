import { FastifyInstance } from "fastify";
import { authMiddleware, requireRole } from "../middlewares/auth";
import ServerModel from "../models/server.model";
import { BlockedDomainModel } from "../models/blocked.model";
import { syncBlocklistToAllServers } from "../utils/xrayClient";

export const getServerList = async (): Promise<string[]> => {
    try {
        const servers = await ServerModel.find({}, 'url').lean();
        const serverList: string[] = servers
            .map(server => server.url)
            .filter((url): url is string => typeof url === 'string' && url.length > 0);
        return serverList;
    } catch (error) {
        console.error(`Getting server list from db error - ${error}`);
        return [];
    }
}

/**
 * Fetch the canonical blocklist from Mongo and push it to every online Xray
 * server in parallel. Runs async from the admin request so slow servers don't
 * hold the UI. Errors are logged per-server — the admin response already
 * succeeded at this point (DB write is the source of truth).
 *
 * Only targets servers with status == "online" to avoid retrying stalled
 * install/offline nodes on every blocklist mutation.
 */
async function pushBlocklistToServersAsync(): Promise<void> {
    try {
        const [items, servers] = await Promise.all([
            BlockedDomainModel.find({}, { _id: 0, site: 1 }).lean(),
            // Push to every server with a non-empty url. Don't filter by status:
// install sets status="online" once but it's never refreshed when a server
// actually goes up or down, so gating on it would permanently skip nodes
// that simply missed the status write. Unreachable servers surface as a
// per-server "Failed" in the sync result — that's the UI's job to display.
ServerModel.find({ url: { $exists: true, $nin: [null, ''] } }, 'url name').lean(),
        ]);

        const domains = items.map(i => i.site).filter(Boolean) as string[];
        const urls = servers.map(s => s.url!).filter(Boolean);
        if (urls.length === 0) {
            console.log('[blocklist-sync] no online servers to sync');
            return;
        }

        const results = await syncBlocklistToAllServers(urls, domains);
        const failed = results.filter(r => !r.ok);
        if (failed.length > 0) {
            console.warn(
                `[blocklist-sync] ${results.length - failed.length}/${results.length} ok, ` +
                `failed: ${failed.map(f => `${f.xrayApiUrl} (${f.error})`).join(', ')}`
            );
        } else {
            console.log(`[blocklist-sync] pushed ${domains.length} domains to ${results.length} servers`);
        }
    } catch (err: any) {
        console.error(`[blocklist-sync] fatal error: ${err?.message ?? err}`);
    }
}

export default async function (fastify: FastifyInstance) {
    const pre = [authMiddleware, requireRole('dev', 'admin')];

    function sanitizeDomain(raw: string): string {
        if (!raw) return "";
        let d = raw.trim().toLowerCase();

        // strip wildcard prefix
        d = d.replace(/^\*\./, "");

        // strip protocol: https://, http://, ftp://, etc.
        d = d.replace(/^[a-z][a-z0-9+\-.]*:\/\//, "");

        // strip www.
        d = d.replace(/^www\./, "");

        // strip path, query, fragment
        d = d.replace(/[/?#].*$/, "");

        // strip port
        d = d.replace(/:\d+$/, "");

        // must look like a valid domain (at least one dot, no spaces)
        if (!d || !d.includes(".") || /\s/.test(d)) return "";

        return d;
    }

    // GET: list all blocked domains for public
    fastify.get(
        "/list",
        async (_req, reply) => {
            const items = await BlockedDomainModel.find(
                {},
                { _id: 0, site: 1 }
            ).lean();

            return reply.success(
                items.map(i => i.site),
                "Blocklist fetched"
            );
        }
    );

    // POST: add domain  — auth restored 2026-10-08: it was commented out,
    // making this the only unauthenticated write in the whole API.
    fastify.post(
        "/add",
        { preHandler: pre },
        async (req: any, reply) => {
            let { domain } = req.body;
            if (!domain) return reply.error("domain required", 400);

            const site = sanitizeDomain(domain);
            if (!site) return reply.error("invalid domain", 400);

            const res = await BlockedDomainModel.updateOne(
                { site },
                { $setOnInsert: { site } },
                { upsert: true }
            );

            // Fire-and-forget push to Xray servers. Only trigger when the DB
            // state actually changed — repeated admin clicks on the same domain
            // shouldn't kick off a fleet-wide Xray restart.
            const changed = !!(res as any).upsertedCount || !!(res as any).modifiedCount;
            if (changed) {
                void pushBlocklistToServersAsync();
            }

            return reply.success([site], "Domain added");
        }
    );

    // DELETE: remove domain
    fastify.delete(
        "/remove/:domain",
        { preHandler: pre },
        async (req: any, reply) => {
            let { domain } = req.params;
            if (!domain) return reply.error("domain required", 400);

            const site = sanitizeDomain(domain);
            if (!site) return reply.error("invalid domain", 400);

            const res = await BlockedDomainModel.deleteOne({ site });

            if (res.deletedCount > 0) {
                void pushBlocklistToServersAsync();
            }

            return reply.success([site], "Domain removed");
        }
    );

    // POST: manual resync — admin-only escape hatch if an Xray server comes
    // back online after a blocklist change happened while it was offline, or
    // if admin suspects drift. Returns per-server pass/fail so UI can show
    // exactly which nodes synced and which didn't.
    fastify.post(
        "/resync",
        { preHandler: pre },
        async (_req, reply) => {
            try {
                const [items, servers] = await Promise.all([
                    BlockedDomainModel.find({}, { _id: 0, site: 1 }).lean(),
                    // Push to every server with a non-empty url. Don't filter by status:
// install sets status="online" once but it's never refreshed when a server
// actually goes up or down, so gating on it would permanently skip nodes
// that simply missed the status write. Unreachable servers surface as a
// per-server "Failed" in the sync result — that's the UI's job to display.
ServerModel.find({ url: { $exists: true, $nin: [null, ''] } }, 'url name').lean(),
                ]);

                const domains = items.map(i => i.site).filter(Boolean) as string[];
                const urls = servers.map(s => s.url!).filter(Boolean);
                const results = await syncBlocklistToAllServers(urls, domains);

                return reply.success(
                    {
                        domainCount: domains.length,
                        serverCount: urls.length,
                        results,
                        failed: results.filter(r => !r.ok),
                    },
                    "Resync complete"
                );
            } catch (err: any) {
                return reply.error(`Resync failed: ${err?.message ?? err}`, 500);
            }
        }
    );
}
