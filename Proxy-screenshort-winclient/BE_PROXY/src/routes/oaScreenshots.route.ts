import type { FastifyInstance } from 'fastify';
import { hasOssScreenshotStorage, screenshotFiles } from '../utils/screenshotStorage';
import { UserModel } from '../models/user.model';
import { WebsiteModel } from '../models/website.model';
import { UserScreen } from '../models/userScreen.model';
import { parseTargets, validSyncToken } from '../services/oaSync.service';
import { reviewedIdentityAccess } from '../services/oaIdentityMapping';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sites = new Set(['jun88', '789bet', '88okpay']);
function validDate(value: unknown): value is string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const day = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}
function mediaUrl(value: unknown, base: URL): string | null {
    if (typeof value !== 'string' || value.length > 2048) return null;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password && url.origin === base.origin
            && url.pathname.startsWith(base.pathname.replace(/\/$/, '') + '/') ? url.href : null;
    } catch { return null; }
}

export default async function oaScreenshotsRoutes(app: FastifyInstance) {
    app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'no-store'); return payload; });
    app.get<{ Params: { employeeId: string }; Querystring: Record<string, string> }>('/screenshots/:employeeId', {
        preHandler: async (request, reply) => {
            if (!validSyncToken(process.env.OA_SCREENSHOTS_TOKEN, request.headers.authorization)) return reply.code(401).send({ error: 'unauthorized' });
        },
    }, async (request, reply) => {
        if (process.env.OA_SCREENSHOTS_ENABLED !== 'true') return reply.code(503).send({ error: 'screenshots_disabled' });
        const { brandId, employeeName, startDate, endDate, page: pageRaw = '1' } = request.query;
        const employeeId = request.params.employeeId.toLowerCase();
        const page = Number(pageRaw);
        if (!uuid.test(employeeId) || (brandId !== undefined && !uuid.test(brandId)) || typeof employeeName !== 'string' || !employeeName.trim()
            || employeeName.length > 60 || /[\x00-\x1f]/.test(employeeName) || !validDate(startDate) || !validDate(endDate)
            || !/^\d+$/.test(pageRaw) || !Number.isSafeInteger(page) || page < 1 || page > 10000) return reply.code(400).send({ error: 'invalid_query' });
        const start = new Date(`${startDate}T00:00:00+07:00`);
        const end = new Date(`${endDate}T23:59:59.999+07:00`);
        if (end < start || end.getTime() - start.getTime() >= 31 * 86400000) return reply.code(400).send({ error: 'invalid_query' });
        let target;
        let mediaBase: URL | undefined;
        try {
            target = brandId ? parseTargets(process.env.OA_SYNC_TARGETS)[brandId.toLowerCase()] : undefined;
            if (process.env.R2_PUBLIC) {
                mediaBase = new URL(process.env.R2_PUBLIC);
                if (mediaBase.protocol !== 'https:' || mediaBase.username || mediaBase.password) throw new Error();
            }
            if (!mediaBase && !hasOssScreenshotStorage()) throw new Error();
        } catch { return reply.code(503).send({ error: 'screenshots_not_configured' }); }
        const pageSize = 20;
        const empty = { matched: false, items: [], total: 0, page, pageSize };
        try {
            let account = await UserModel.findOne({ oaEmployeeId: employeeId }).select('username name role websites group_id oaEmployeeId').lean().exec();
            const identityAccess = await reviewedIdentityAccess({ id: employeeId, name: employeeName.trim(), brandId: brandId?.toLowerCase() ?? null }, account);
            if (identityAccess === false) return empty;
            if (identityAccess !== true) {
            if (!target) return empty;
            const site = await WebsiteModel.findById(target.websiteId).select('name').lean().exec();
            if (!site || !sites.has(site.name.trim().toLowerCase())) return empty;
            if (!account) {
                if (request.query.allowNameMatch !== 'true') return reply.code(409).send({ error: 'ambiguous_employee' });
                const name = employeeName.trim();
                const matches = await UserModel.find({ role: 'user', websites: { $in: [target.websiteId] }, $or: [{ username: name }, { name }] })
                    .select('username role websites oaEmployeeId').limit(2).lean().exec();
                if (matches.length > 1 || (matches[0]?.oaEmployeeId && matches[0].oaEmployeeId !== employeeId)) return reply.code(409).send({ error: 'ambiguous_employee' });
                account = matches[0] ?? null;
            }
            if (!account || account.role !== 'user' || !account.websites?.some(id => String(id).toLowerCase() === target.websiteId.toLowerCase())) return empty;
            }
            if (!account) return empty;
            // Legacy username-only captures cannot prove ownership after a rename/reuse.
            const filter = { username: account.username, userId: account._id, createdAt: { $gte: start, $lte: end } };
            const [rows, total] = await Promise.all([
                UserScreen.find(filter).select('_id createdAt files').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean().exec(),
                UserScreen.countDocuments(filter).exec(),
            ]);
            const items = await Promise.all(rows.map(async row => ({
                id: String(row._id), createdAt: row.createdAt.toISOString(),
                files: await screenshotFiles(row.files.slice(0, 20), value => mediaBase ? mediaUrl(value, mediaBase) : null),
            })));
            return { matched: true, items, total, page, pageSize };
        } catch { return reply.code(503).send({ error: 'screenshots_unavailable' }); }
    });
}
