import { FastifyInstance } from 'fastify';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { parseMappings, parseRoster, parseTargets, syncRoster, validSyncToken } from '../services/oaSync.service';
import { mongoSyncStore, OaSyncLock, syncIndexesReady } from '../services/oaSync.store';

export default async function oaSyncRoutes(app: FastifyInstance) {
    app.post('/employees', { bodyLimit: 5 * 1024 * 1024, preHandler: async (request, reply) => {
        if (!validSyncToken(process.env.OA_SYNC_TOKEN, request.headers.authorization)) return reply.code(401).send({ error: 'unauthorized' });
    } }, async (request, reply) => {
        if (process.env.OA_SYNC_ENABLED !== 'true') return reply.code(503).send({ error: 'sync_disabled' });
        let roster;
        let targets;
        let mappings;
        try { targets = parseTargets(process.env.OA_SYNC_TARGETS); } catch { return reply.code(503).send({ error: 'sync_not_configured' }); }
        try { roster = parseRoster(request.body); } catch { return reply.code(400).send({ error: 'invalid_roster' }); }
        try {
            const path = process.env.OA_SYNC_MAPPINGS_FILE;
            let raw = process.env.OA_SYNC_MAPPINGS;
            if (path) {
                if (raw || !isAbsolute(path) || (await stat(path)).size > 5 * 1024 * 1024) throw new Error('invalid_mapping_file');
                raw = await readFile(path, 'utf8');
            }
            if (raw && Buffer.byteLength(raw) > 5 * 1024 * 1024) throw new Error('mapping_too_large');
            mappings = parseMappings(raw);
        } catch { return reply.code(503).send({ error: 'sync_not_configured' }); }
        if (!await syncIndexesReady()) return reply.code(503).send({ error: 'sync_indexes_not_ready' });
        try {
            const lock = await OaSyncLock.findOneAndUpdate({ _id: 'oa-checkin', busy: { $ne: true } }, { $set: { busy: true, startedAt: new Date() } }, { upsert: true, new: true }).exec();
            if (!lock) return reply.code(409).send({ error: 'sync_busy' });
        } catch (error: any) {
            return reply.code(error?.code === 11000 ? 409 : 503).send({ error: error?.code === 11000 ? 'sync_busy' : 'sync_unavailable' });
        }
        try { return await syncRoster(roster, targets, mongoSyncStore, mappings); }
        finally { await OaSyncLock.updateOne({ _id: 'oa-checkin' }, { $set: { busy: false } }).exec(); }
    });
}
