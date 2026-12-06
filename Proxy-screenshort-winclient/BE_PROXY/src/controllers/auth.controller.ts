import { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService } from '../services/auth.service';
import { LoginInput, UserLoginInput } from '../contracts/auth.contracts';

const authService = new AuthService();

export class AuthController {
    async adminLogin(
        request: FastifyRequest<{ Body: LoginInput }>,
        reply: FastifyReply
    ) {
        try {
            const ip = request.headers['cf-connecting-ip'] as string || request.ip;
            const result = await authService.adminLogin(request.body, ip);
            reply.success(result, 'Login success');
        } catch (err: any) {
            if (err?.message === 'Invalid username or password') {
                return reply.error(err.message, 401);
            }
            if (err?.message === 'Admin only') {
                return reply.error('Forbidden', 403);
            }
            reply.error('Failed to login', 500, err);
        }
    }

    async vpnLogin(
        request: FastifyRequest<{ Body: UserLoginInput }>,
        reply: FastifyReply
    ) {
        try {
            const ip = request.headers['cf-connecting-ip'] as string || request.ip;
            const result = await authService.vpnLogin(request.body, ip);
            reply.success(result, 'Login success');
        } catch (err: any) {
            if (err?.message === 'Invalid username or password') {
                return reply.error(err.message, 401);
            }
            if (err?.message === 'User only') {
                return reply.error("You don't have user account.", 403);
            }
            reply.error('Failed to login', 500, err);
        }
    }
}
