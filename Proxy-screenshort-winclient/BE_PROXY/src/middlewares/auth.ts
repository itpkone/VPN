import { FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { UserModel } from '../models/user.model';
import { AdminAccountModel, separateAdminAccounts } from '../models/adminAccount.model';
import {
    canLoginBackend,
    hasGlobalWebsiteAccess,
    isReadOnlyRole,
    canViewScreenRole,
} from '../utils/rank';

declare module 'fastify' {
    interface FastifyRequest {
        authUser?: {
            id: string;
            username: string;
            role: string;
            /** Website ids assigned to this principal (optional for dev only). */
            websites: string[];
            /** Only dev sees all websites; an empty scope sees no tenant data. */
            fullAccess: boolean;
            /** May view screen recordings: dev / manager / leader / oa / trainer. */
            canViewScreen: boolean;
            /** oa = read-only principal (may view but never mutate). */
            readOnly: boolean;
        };
    }
}

function getJwtSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('JWT_SECRET is not set');
    }
    return secret;
}

export function requireRole(...roles: string[]) {
    return async (request: FastifyRequest, reply: FastifyReply) => {
        if (!request.authUser) {
            return reply.error('Unauthorized', 401);
        }
        if (!roles.includes(request.authUser.role)) {
            return reply.error('Forbidden: insufficient permissions', 403);
        }
    };
}

export async function authMiddleware(
    request: FastifyRequest,
    reply: FastifyReply
) {
    try {
        const auth = request.headers.authorization;
        if (!auth || !auth.startsWith('Bearer ')) {
            return reply.error('Unauthorized', 401);
        }

        const token = auth.substring('Bearer '.length);
        const decoded = jwt.verify(token, getJwtSecret()) as {
            sub: string;
            username: string;
            role: string;
            iat: number;
            exp: number;
        };

        // Ensure the token principal still exists. Admin/dev now live in
        // AdminAccount; the User fallback keeps already-issued legacy admin
        // tokens alive during the migration window.
        // Unified model: everyone lives in the User collection. Backend roles
        // (trainer/leader/manager/oa/dev) authenticate here; `user` is VPN-only.
        let principal = null;
        if (canLoginBackend(decoded.role)) {
            principal = separateAdminAccounts()
                ? await AdminAccountModel.findOne({ accountVersion: 2, $or: [{ _id: decoded.sub }, { legacyUserId: decoded.sub }] }).exec()
                : await UserModel.findById(decoded.sub).exec();
        } else if (decoded.role === 'user') {
            principal = await UserModel.findOne({
                _id: decoded.sub,
                ...(separateAdminAccounts() ? {} : { role: 'user' }),
            }).exec();
        }

        // Work/VPN status must not invalidate an authenticated session.
        if (!principal) {
            return reply.error('Unauthorized', 401);
        }

        const websites = (((principal as any).websites ?? []) as any[]).map(
            (w) => w.toString()
        );
        // Use current permissions, not a role retained in an older token.
        const role = separateAdminAccounts() && decoded.role === 'user' ? 'user' : principal.role;
        const fullAccess = hasGlobalWebsiteAccess(role);
        // Screen access uses a separate role allowlist, within scope + rank.
        const canViewScreen = canViewScreenRole(role);
        // Read-only principals (trainer / oa) may view but never mutate.
        const readOnly = isReadOnlyRole(role);

        request.authUser = {
            id: String(principal._id ?? decoded.sub),
            username: principal.username ?? decoded.username,
            role,
            websites,
            fullAccess,
            canViewScreen,
            readOnly,
        };
    } catch (err) {
        return reply.error('Unauthorized', 401);
    }
}
