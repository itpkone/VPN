import { FastifyInstance } from 'fastify';
import { UserController } from '../controllers/user.controller';
import { CreateUserInput, ListUsersQuery, UpdateUserInput, BulkCreateInput, UpdateUserConnectedInput, ConnectUsersInput, CheckServerQuery } from '../contracts/user.contracts';
import { authMiddleware, requireRole } from '../middlewares/auth';
import { getVpnCheckLimit } from '../services/vpnRateLimit.service';
import { rateLimit } from '../middlewares/rateLimit';

import { createAdminUserSchema, updateAdminUserSchema } from '../schemas/adminUser.schema';
const controller = new UserController();

export default async function userRoutes(app: FastifyInstance) {
    // Read — all backend roles (trainer/oa are read-only but can view lists).
    const preRead = [ authMiddleware, requireRole('dev', 'oa', 'manager', 'leader', 'trainer', 'it-hardware')];
    // Write — only mutating roles (leader/manager/dev); trainer/oa are read-only.
    const preWrite = [ authMiddleware, requireRole('dev', 'manager', 'leader', 'it-hardware')];
    // Create — same as write, plus oa: OA may add members but ONLY `oa` accounts
    // (the controller's canCreateRole guard enforces the target role = oa). Every
    // other write route (update/delete/bulk/reset) stays preWrite — OA excluded.
    const preCreate = [ authMiddleware, requireRole('dev', 'manager', 'leader', 'oa', 'it-hardware')];
    // Edit/delete — OA may also manage user/trainer/leader/manager in its websites.
    // The controller checks target role and website scope.
    const preEdit = [ authMiddleware, requireRole('dev', 'manager', 'leader', 'oa', 'it-hardware')];
    // Hardware support may reset VPN enrollment; changing 2FA requirements stays dev-only.
    const preResetOtp = [ authMiddleware, requireRole('dev', 'it-hardware')];

    // Public endpoints. Bucket per (IP + username): an office shares one NAT IP and
    // a 2FA connect costs 2-3 requests, so a per-IP-only bucket 429s a whole shift
    // logging in together. 120/min per user is far above real usage (connect + a
    // watchdog refresh now and then) while still capping abuse.
    const checkUserLimit = rateLimit({ max: 120, windowMs: 60_000, perUser: true });

    app.get<{ Querystring: ListUsersQuery }>('/', { preHandler: preRead }, controller.list.bind(controller));

    // Aggregate counts for the admin dashboard summary card.
    app.get('/stats', { preHandler: preRead }, controller.stats.bind(controller));

    app.post<{ Body: CreateUserInput }>('/', { preHandler: preCreate, schema: createAdminUserSchema }, controller.create.bind(controller));

    app.post<{ Body: BulkCreateInput["Body"] }>('/bulkCreate', { preHandler: preWrite }, controller.bulkCreate.bind(controller));

    app.patch<{ Params: { id: string }; Body: UpdateUserInput }>('/:id', { preHandler: preEdit, schema: updateAdminUserSchema }, controller.update.bind(controller));

    app.delete<{ Params: { id: string } }>('/:id', { preHandler: preEdit }, controller.delete.bind(controller));

    // Admin "reset device" — clears deviceId so the user can re-bind on a new PC.
    // (Device binding is deprecated/unused; kept harmless. Reset OTP is below.)
    app.patch<{ Params: { id: string } }>('/:id/reset-device', { preHandler: preWrite }, controller.resetDevice.bind(controller));

    // Admin "Reset OTP" — wipe a user's 2FA secret + enrollment so they re-enroll.
    app.patch<{ Params: { id: string } }>('/:id/reset-otp', { preHandler: preResetOtp }, controller.resetTotp.bind(controller));

    app.patch<{ Params: { id: string }; Body: UpdateUserConnectedInput }>('/:id/is-connected', controller.updateIsConnected.bind(controller));

    app.post<{ Body: ConnectUsersInput }>('/connect', controller.connect.bind(controller));

    // Public: Win_client fetches the QR to enroll Google Authenticator (first-time
    // setup only — refused once the account is already enrolled).
    app.get<{ Querystring: { username?: string } }>('/totp/enroll', { preHandler: checkUserLimit }, controller.enrollTotp.bind(controller));

    app.get<{ Querystring: CheckServerQuery }>('/check-server', { preHandler: checkUserLimit }, controller.checkServer.bind(controller));

    app.get<{ Querystring: CheckServerQuery }>('/check-user', {
        config: { rateLimit: { max: getVpnCheckLimit, timeWindow: '1 minute' } },
        preHandler: checkUserLimit,
    }, controller.checkUserStatus.bind(controller));

}
