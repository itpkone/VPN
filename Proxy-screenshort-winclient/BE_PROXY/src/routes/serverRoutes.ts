import { FastifyInstance } from 'fastify';
import { createServerSchema, getAllServersSchema, getInstallScriptSchema, registerServerSchema } from "../schemas/server.Schemas";
import { CreateServerInput, UpdateServerInput } from '../contracts/server.contracts';
import { authMiddleware, requireRole } from '../middlewares/auth';
import ServerModel from "../models/server.model";
import { ServerController } from '../controllers/server.controller';
import axios from 'axios';
import { env } from '../env';
import { dashboardServers } from '../controllers/dashboard.controller';

const controller = new ServerController();

export default async function serversRoutes(app: FastifyInstance) {
    const preDev = [authMiddleware, requireRole('dev')];
    const preDashboard = [authMiddleware, requireRole('trainer', 'leader', 'manager', 'oa', 'dev')];
    app.get('/dashboard', { preHandler: preDashboard }, dashboardServers);

    // Shared infrastructure and global metrics have no website scope.
    app.get('/', { preHandler: preDev, schema: getAllServersSchema }, async (request, reply) => {
        const servers = await ServerModel.find().select("-__v").sort({ name: 1 });
        return reply.success(servers);
    });

    // Keep the Xray key server-side. Shared-node data/actions are DEV-only.
    app.post<{ Body: { serverUrl: string; method: string; path: string; data?: unknown } }>(
        '/xray',
        {
            preHandler: preDev,
            schema: { body: {
                type: 'object', required: ['serverUrl', 'method', 'path'], additionalProperties: false,
                properties: {
                    serverUrl: { type: 'string' }, method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
                    path: { type: 'string' }, data: {},
                },
            } },
        },
        async (request, reply) => {
            const { serverUrl, method, path, data } = request.body;
            const allowed =
                (method === 'GET' && /^\/(health|status|users)(\?page=\d+&limit=\d+)?$/.test(path)) ||
                (method === 'POST' && ['/install', '/users'].includes(path)) ||
                (method === 'PUT' && ['/users', '/blocklist'].includes(path)) ||
                (method === 'DELETE' && (path === '/delete' || /^\/users\/[^/?#]+$/.test(path)));
            if (!allowed) return reply.error('Unsupported Xray operation', 400);
            const server = await ServerModel.findOne({ url: serverUrl }).exec();
            if (!server?.url) return reply.error('Server not found', 404);
            if (!env.XRAY_API_KEY) return reply.error('Xray API key is not configured', 503);
            try {
                const response = await axios.request({
                    method, url: `${server.url.replace(/\/$/, '')}${path}`, data,
                    headers: { 'x-api-key': env.XRAY_API_KEY },
                    timeout: path === '/install' ? 180000 : path === '/delete' ? 60000 : 10000,
                    maxRedirects: 0,
                });
                return reply.send(response.data);
            } catch (error) {
                // Never return Axios config/headers, which contain the shared key.
                const status = axios.isAxiosError(error) ? error.response?.status : undefined;
                return reply.error('Xray request failed', status && status >= 400 && status < 600 ? status : 502);
            }
        }
    );

    // Write — dev only (adding/removing xray nodes is infra, not per-brand admin)
    app.post<{ Body: CreateServerInput }>('/', { preHandler: preDev, schema: createServerSchema }, controller.add.bind(controller));
    app.patch<{ Params: { id: string }; Body: UpdateServerInput }>('/:id', { preHandler: preDev }, controller.update.bind(controller));
    app.delete<{ Params: { id: string } }>('/:id', { preHandler: preDev }, controller.remove.bind(controller));

    // Install script — token-gated (VPS fetches this via curl with ?token=...)
    app.get<{ Params: { id: string }; Querystring: { token?: string } }>(
        '/:id/install-script',
        { schema: getInstallScriptSchema },
        controller.installScript.bind(controller)
    );

    // Rotate install token (admin-only) — used when re-installing after expiry
    app.post<{ Params: { id: string } }>(
        '/:id/install-token',
        { preHandler: preDev },
        controller.rotateInstallToken.bind(controller)
    );

    // Register callback — every registration consumes a fresh install token
    app.post('/register', { schema: registerServerSchema }, controller.register.bind(controller));
}
