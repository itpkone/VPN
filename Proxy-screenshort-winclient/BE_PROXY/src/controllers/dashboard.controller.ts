import { FastifyReply, FastifyRequest } from 'fastify';
import axios from 'axios';
import ServerModel from '../models/server.model';
import { GroupModel } from '../models/group.model';
import { websiteScopeFilter } from '../utils/scope';
import { env } from '../env';

function validHealth(value: any): boolean {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
        ['running', 'stopped'].includes(value.xray) &&
        (value.active_users === null || (Number.isSafeInteger(value.active_users) && value.active_users >= 0)) &&
        (value.status === undefined || ['ok', 'degraded', 'unhealthy'].includes(value.status)) &&
        (value.details === undefined || (value.details !== null && typeof value.details === 'object' &&
            !Array.isArray(value.details) && (value.details.tls_cert_expires_in_days == null ||
                Number.isFinite(value.details.tls_cert_expires_in_days))));
}

export async function dashboardServers(request: FastifyRequest, reply: FastifyReply) {
    const auth = request.authUser;
    if (!auth) return reply.error('Unauthorized', 401);
    const isDev = auth.role === 'dev';
    const scope = websiteScopeFilter(auth);
    const groups = isDev ? [] : await GroupModel.find(scope).select('_id server').lean();
    const servers = await ServerModel.find(isDev ? {} : { _id: { $in: groups.map(g => g.server) } })
        .select('_id name url').sort({ name: 1 }).lean();

    const data = await Promise.all(servers.map(async (server) => {
        const card = { _id: server._id, name: server.name };
        if (!server.url) return { ...card, health: null };
        let health;
        try {
            const response = await axios.get(`${server.url.replace(/\/$/, '')}/health`, {
                headers: { 'x-api-key': env.XRAY_API_KEY }, timeout: 10000, maxRedirects: 0,
            });
            health = response.data;
        } catch (error) {
            if (axios.isAxiosError(error) && error.response?.status === 503) health = error.response.data;
        }
        if (!validHealth(health)) return { ...card, health: null };
        if (isDev) return { ...card, health };
        // Online totals include all clients on each visible server.
        return { ...card, health: {
            xray: health.xray, active_users: health.active_users,
            details: { tls_cert_expires_in_days: health.details?.tls_cert_expires_in_days },
        } };
    }));
    return reply.success(data);
}
