import { FastifyInstance } from 'fastify';
import { authMiddleware, requireRole } from '../middlewares/auth';
import { WebsiteRepository } from '../repositories/website.repository';
import { AuthController } from '../controllers/auth.controller';
import { LoginInput, UserLoginInput } from '../contracts/auth.contracts';

const controller = new AuthController();

export default async function authRoutes(app: FastifyInstance) {
    app.post<{ Body: LoginInput }>('/login', { schema: { body: { type: 'object', required: ['username', 'password'], additionalProperties: false, properties: { username: { type: 'string', minLength: 1, maxLength: 128 }, password: { type: 'string', minLength: 1, maxLength: 1024 } } } } }, controller.adminLogin.bind(controller));
    app.get('/me', { preHandler: [authMiddleware, requireRole('trainer', 'leader', 'manager', 'oa', 'it-hardware', 'dev')] }, async (request, reply) => {
        const auth = request.authUser!;
        const websites = await new WebsiteRepository().findAll(auth.fullAccess ? undefined : auth.websites);
        return reply.success({ user: { id: auth.id, username: auth.username, role: auth.role, websites: auth.websites }, websites });
    });
    app.post<{ Body: UserLoginInput }>('/vpn/login', controller.vpnLogin.bind(controller));
}
