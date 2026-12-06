import type { FastifyInstance } from 'fastify';
import { validSyncToken } from '../services/oaSync.service';
import { OaSyncLock } from '../services/oaSync.store';
import { previewDeletion, executeDeletion, validDeleteSource } from '../services/oaDelete.service';

export default async function oaDeleteRoutes(app: FastifyInstance) {
    for (const preview of [true, false]) app.post<{ Params: { employeeId: string }; Body: { employee: unknown; confirmationToken?: string } }>(
        `/employees/:employeeId/${preview ? 'delete-preview' : 'delete'}`, { bodyLimit: 16 * 1024, preHandler: async (request, reply) => {
            if (!validSyncToken(process.env.OA_SYNC_TOKEN, request.headers.authorization)) return reply.code(401).send({ error: 'unauthorized' });
        } }, async (request, reply) => {
            if (process.env.OA_DELETE_ENABLED !== 'true') return reply.code(503).send({ error: 'delete_disabled' });
            const source = request.body?.employee;
            if (!validDeleteSource(source) || source.id !== request.params.employeeId || (!preview && typeof request.body.confirmationToken !== 'string')) return reply.code(400).send({ error: 'invalid_query' });
            let locked = false;
            try {
                if (!preview) {
                    try {
                        const lock = await OaSyncLock.findOneAndUpdate({ _id: 'oa-checkin', busy: { $ne: true } }, { $set: { busy: true, startedAt: new Date() } }, { upsert: true, new: true }).exec();
                        if (!lock) return reply.code(409).send({ error: 'delete_busy' });
                        locked = true;
                    } catch { return reply.code(409).send({ error: 'delete_busy' }); }
                }
                return preview ? await previewDeletion(source, process.env.OA_SYNC_TOKEN!)
                    : await executeDeletion(source, request.body.confirmationToken!, process.env.OA_SYNC_TOKEN!);
            } catch (e) {
                const conflict = e instanceof Error && e.message === 'delete_conflict';
                return reply.code(conflict ? 409 : 503).send({ error: conflict ? 'delete_conflict' : 'delete_failed' });
            } finally {
                if (locked) await OaSyncLock.updateOne({ _id: 'oa-checkin' }, { $set: { busy: false } }).exec();
            }
        });
}
