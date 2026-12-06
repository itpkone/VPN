import { FastifyReply, FastifyRequest } from 'fastify';
import mongoose from 'mongoose';
import { UserRepository } from '../repositories/user.repository';
import { UserService } from '../services/user.service';
import { CreateUserInput, ListUsersQuery, UpdateUserInput, BulkCreateInput, UpdateUserConnectedInput, ConnectUsersInput, CheckServerQuery } from '../contracts/user.contracts';
import { isWithinWorkingHours } from '../utils/workingHours';
import { emitToUsername } from '../services/socket.service';
import { GroupDocument } from '../models/group.model';
import { UserRole } from '../models/user.model';
import { separateAdminAccounts } from '../models/adminAccount.model';
import { syncUserToXray } from '../utils/xrayClient';
import { idsWithinScope, docWithinScope, websiteScopeFilter, roleRankFilter } from '../utils/scope';
import { canCreateRole, canEditTarget, canMutate, canSeeRole, hasGlobalWebsiteAccess, isGlobalRole, visibleRoles } from '../utils/rank';
import {
    generateTotpSecret, buildOtpauthUri, verifyTotp, encryptSecret, decryptSecret,
    isLockedOut, recordFail, clearFails,
} from '../utils/totp';

import { GroupRepository } from '../repositories/group.repository';
import { adminUserDto } from '../utils/adminUser';
import { canAddGroupMember } from '../utils/groupMembership';

async function groupAssignmentError(auth: any, groupId: any, websites: any[], currentGroupId?: any): Promise<string | null> {
    if (groupId === undefined || groupId === null || groupId === '') return null;
    if (!mongoose.isValidObjectId(groupId)) return 'Invalid group';
    const group = await new GroupRepository().findById(String(groupId));
    if (!group) return 'Group not found';
    if (String(groupId) !== String(currentGroupId) && !canAddGroupMember(auth?.role, group)) return 'Your role cannot add members to this group';
    if (!docWithinScope(auth, group.websites ?? [])) return 'Group is outside your scope';
    if (!auth?.fullAccess && !(group.websites ?? []).some(w => websites.map(String).includes(String(w)))) return 'Group does not belong to the account websites';
    return null;
}
const userRepo = new UserRepository();
const userService = new UserService(userRepo);

export class UserController {
    async list(request: FastifyRequest<{ Querystring: ListUsersQuery }>, reply: FastifyReply) {
        try {
            const { role, site, page, limit, search, group, accountType } = request.query;
            if (accountType && accountType !== 'user' && accountType !== 'admin') return reply.error('Invalid account type', 400);
            const auth = request.authUser;

            // Unified list: website scope ∩ rank-visible roles. A leader never
            // sees a manager, a manager never sees dev, scoped roles never see
            // other websites. (Aggregation $match needs real ObjectIds — no auto-cast.)
            const match: Record<string, any> = {
                ...websiteScopeFilter(auth),
                ...roleRankFilter(auth),
            };
            if (accountType) match.$and = [{ role: accountType === 'user' ? 'user' : { $ne: 'user' } }];
            // Narrow to a requested role, but never beyond rank visibility.
            if (role) {
                if (auth && !isGlobalRole(auth.role) && !visibleRoles(auth.role).includes(role)) {
                    return reply.success({ users: [], total: 0, page: 1, limit: 10 }, 'Successfully get the user list.');
                }
                match.role = role;
            }
            // Narrow to a specific site (must be within the requester's scope).
            if (site && mongoose.isValidObjectId(site) && (!auth || auth.fullAccess || auth.websites.includes(site))) {
                match.websites = new mongoose.Types.ObjectId(site);
            }
            // Filter by group.
            if (group && group !== 'all' && mongoose.isValidObjectId(group)) {
                match.group_id = new mongoose.Types.ObjectId(group);
            }
            // Search by username or name (case-insensitive, regex-escaped).
            const q = (search ?? '').trim();
            if (q) {
                const rx = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                match.$or = [
                    { username: { $regex: rx, $options: 'i' } },
                    { name: { $regex: rx, $options: 'i' } },
                ];
            }

            const pageNum = Math.max(1, Number(page) || 1);
            const limitNum = Math.min(100, Math.max(1, Number(limit) || 10));
            const skip = (pageNum - 1) * limitNum;

            const { data, total } = await userRepo.findAccountsPagedDeduped(match, skip, limitNum, accountType);
            reply.success({ users: data.map(user => adminUserDto(user, auth)), total, page: pageNum, limit: limitNum }, 'Successfully get the user list.');
        } catch (err) {
            reply.error('Failed to get users', 500, err);
        }
    }

    async stats(request: FastifyRequest, reply: FastifyReply) {
        try {
            const data = await userRepo.getStats(request.authUser);
            reply.success(data, 'User stats');
        } catch (err) {
            reply.error('Failed to get user stats', 500, err);
        }
    }

    async create(request: FastifyRequest<{ Body: CreateUserInput }>, reply: FastifyReply) {
        try {
            const role = request.body.role ?? 'user';
            const auth = request.authUser;

            // Only leader/manager/dev may create; trainer/oa are read-only.
            if (!auth || !canMutate(auth.role)) {
                return reply.error('You do not have permission to create accounts', 403);
            }
            // Rank: a creator may only create roles it is allowed to
            // (dev→all, manager→trainer/leader/user, leader→user).
            if (!canCreateRole(auth.role, role)) {
                return reply.error(`You cannot create a "${role}" account`, 403);
            }
            // Only dev carries no website binding; all other roles must
            // be assigned at least one website within the creator's scope.
            if (hasGlobalWebsiteAccess(role)) (request.body as any).websiteIds = [];
            const websiteIds: string[] = ((request.body as any).websiteIds ?? []).map(String);
            if (!hasGlobalWebsiteAccess(role) && websiteIds.length === 0) {
                return reply.error('Must assign at least one website', 400);
            }
            if (!idsWithinScope(auth, websiteIds)) {
                return reply.error('Cannot assign a website outside your scope', 403);
            }

            const groupError = await groupAssignmentError(auth, request.body.group_id, websiteIds);
            if (groupError) return reply.error(groupError, 403);
            // Username is the login key → globally unique across all roles.
            const exists = await userRepo.findAccountByUsername(request.body.username, role);
            if (exists) {
                return reply.error('Username already exists', 403);
            }

            const created = await userService.createUser({ ...request.body, role });
            return reply.success(adminUserDto(created, auth), 'User created', {}, 201);
        } catch (err: any) {
            reply.error('Failed to create user', 500, err);
        }
    }

    async bulkCreate(request: FastifyRequest<BulkCreateInput>, reply: FastifyReply) {
        const { users } = request.body;

        const results: {
            created: any[];
            updated: any[];
            errors: any[]
        } = {
            created: [],
            updated: [],
            errors: []
        };

        const auth = request.authUser;
        for (const u of users) {
            try {
                const role = u.role ?? "user";

                if (!auth || !canMutate(auth.role)) {
                    throw new Error('You do not have permission to create accounts');
                }
                if (!canCreateRole(auth.role, role)) {
                    throw new Error(`You cannot create a "${role}" account`);
                }
                if (hasGlobalWebsiteAccess(role)) (u as any).websiteIds = [];
                const wIds: string[] = ((u as any).websiteIds ?? []).map(String);
                if (!hasGlobalWebsiteAccess(role) && wIds.length === 0) {
                    throw new Error('Must assign at least one website');
                }
                if (!idsWithinScope(auth, wIds)) {
                    throw new Error('Cannot assign a website outside your scope');
                }

                const groupError = await groupAssignmentError(auth, u.group_id, wIds);
                if (groupError) throw new Error(groupError);
                const exists = await userRepo.findAccountByUsername(u.username, role);

                if (exists) {
                    if (!docWithinScope(auth, exists.websites ?? []) || !idsWithinScope(auth, (exists.websites ?? []).map(String)) ||
                        !canSeeRole(auth.role, exists.role) || !canEditTarget(auth.role, exists.role)) {
                        throw new Error('Target is outside your scope');
                    }
                    // Bulk re-import updates working-time / scope on the existing account.
                    const updatePayload: Partial<CreateUserInput> = {
                        start_time: u.start_time,
                        end_time: u.end_time,
                        websiteIds: u.websiteIds,
                        group_id: u.group_id,
                    };
                    await userService.updateUser(exists._id.toString(), updatePayload);
                    results.updated.push({ username: u.username, reason: "Account updated" });
                    continue;
                }
                const created = await userService.createUser({ ...u, role });
                results.created.push(adminUserDto(created, auth));
            } catch (err: any) {
                results.errors.push({ username: u.username, error: err.message });
            }
        }
        reply.success(results, "Users Creation completed");
    }

    async update(request: FastifyRequest<{ Params: { id: string }; Body: UpdateUserInput }>, reply: FastifyReply) {
        try {
            const { id } = request.params;

            const auth = request.authUser;
            const existing = await userRepo.findManagedById(id);
            if (!existing) {
                return reply.error('User not found', 404);
            }

            // The 2FA switch rides this same endpoint, but only dev may flip it —
            // otherwise hiding the column in the FE would be cosmetic.
            if (request.body?.totpEnabled !== undefined && auth?.role !== 'dev') {
                return reply.error('Only dev can change 2FA', 403);
            }

            // Read-only principals (trainer/oa) cannot edit.
            if (!auth || !canMutate(auth.role)) {
                return reply.error('You do not have permission to edit accounts', 403);
            }
            const targetRole = (existing as any).role as UserRole;
            if (separateAdminAccounts() && request.body.role !== undefined && (targetRole === 'user') !== (request.body.role === 'user')) {
                return reply.error('Create a separate account instead of changing account type', 400);
            }
            if (separateAdminAccounts() && targetRole !== 'user' && ['totpEnabled', 'isConnected', 'ip'].some(key => Object.hasOwn(request.body, key))) {
                return reply.error('VPN controls belong to the User account', 400);
            }
            // Must be able to SEE (rank) and be within the target's website scope.
            if (!canSeeRole(auth.role, targetRole) || !docWithinScope(auth, (existing.websites ?? []) as any[])) {
                return reply.error('Target is outside your scope', 403);
            }
            // Non-global editors may only touch roles they could create — a leader
            // cannot edit another leader/manager, a manager not another manager/dev.
            // OA: user/trainer/leader/manager within its websites.
            if (!canEditTarget(auth.role, targetRole)) {
                return reply.error('You cannot modify this account', 403);
            }

            // Credentials, access and routing changes require control of every target website.
            const sensitiveFields = ['password', 'username', 'role', 'status', 'group_id', 'start_time', 'end_time'] as const;
            const changesAccess = sensitiveFields.some(key => request.body[key] !== undefined &&
                String(request.body[key] ?? '') !== String(key === 'group_id' ? (existing.group_id as any)?._id ?? existing.group_id ?? '' : (existing as any)[key] ?? ''));
            if (changesAccess && !idsWithinScope(auth, (existing.websites ?? []).map(String))) {
                return reply.error('Changing access for a shared account requires all its websites', 403);
            }
            const role = request.body.role ?? targetRole;
            // Changing the role requires create rights on the NEW role.
            if (role !== targetRole && !canCreateRole(auth.role, role)) {
                return reply.error(`You cannot assign the "${role}" role`, 403);
            }
            // OA may edit permitted accounts but cannot change their roles.
            if (auth.role === 'oa' && request.body.role !== undefined && role !== targetRole) {
                return reply.error('OA cannot change account roles', 403);
            }

            // Global roles carry no websites; scoped roles keep >=1 in-scope website.
            if (hasGlobalWebsiteAccess(role)) (request.body as any).websiteIds = [];
            const newWebsiteIds = (request.body as any).websiteIds;
            if (newWebsiteIds !== undefined) {
                const ids: string[] = (newWebsiteIds ?? []).map(String);
                if (!hasGlobalWebsiteAccess(role) && ids.length === 0) {
                    return reply.error('Must be assigned at least one website', 400);
                }
                // Only NEWLY-added websites must be within the editor's scope. A
                // scoped editor (e.g. a leader on Jun88) may keep a member's
                // pre-existing websites that lie outside its scope (e.g. 789bet)
                // — it just can't add new ones it doesn't own.
                const existingWs = ((existing as any).websites ?? []).map((w: any) => String(w));
                const added = ids.filter((id) => !existingWs.includes(id));
                const removed = existingWs.filter((id: string) => !ids.includes(id));
                if (!idsWithinScope(auth, [...added, ...removed])) {
                    return reply.error('Cannot assign a website outside your scope', 403);
                }
            }

            if (request.body.group_id !== undefined || newWebsiteIds !== undefined) {
                const effectiveGroupId = request.body.group_id !== undefined
                    ? request.body.group_id : (existing.group_id as any)?._id ?? existing.group_id;
                const groupError = await groupAssignmentError(auth, effectiveGroupId, newWebsiteIds ?? existing.websites ?? [], (existing.group_id as any)?._id ?? existing.group_id);
                if (groupError) return reply.error(groupError, 403);
            }
            // Username is the login key → keep it globally unique when changed.
            if (request.body.username && request.body.username !== (existing as any).username) {
                const dup = await userRepo.findAccountByUsername(request.body.username, role);
                if (dup && dup._id.toString() !== id) {
                    return reply.error('Username already exists', 403);
                }
            }

            const updated = await userService.updateUser(id, { ...request.body, role });
            if (!updated) {
                return reply.error('User not found', 404);
            }
            // Disabling a VPN user → kill its live xray session.
            if (request.body.status === false && (updated as any).role === 'user') {
                try {
                    userService.killUser(updated.username);
                } catch (e) {
                    request.log.error(e, 'Failed to kill user session');
                }
            }
            reply.success(adminUserDto(updated, auth), 'User updated');
        } catch (err) {
            reply.error('Failed to update user', 500, err);
        }
    }

    async delete(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
        try {
            const { id } = request.params;
            const auth = request.authUser;
            const existing = await userRepo.findManagedById(id);
            if (!existing) {
                return reply.error('User not found', 404);
            }

            if (!auth || !canMutate(auth.role)) {
                return reply.error('You do not have permission to delete accounts', 403);
            }
            const targetRole = (existing as any).role as UserRole;
            if (!canSeeRole(auth.role, targetRole) || !docWithinScope(auth, (existing.websites ?? []) as any[])) {
                return reply.error('Target is outside your scope', 403);
            }
            if (!canEditTarget(auth.role, targetRole)) {
                return reply.error('You cannot delete this account', 403);
            }

            if (!idsWithinScope(auth, (existing.websites ?? []).map(String))) {
                return reply.error('Deleting a shared account requires all its websites', 403);
            }
            await userService.deleteUser(id);
            // Remove from xray if it was a VPN user.
            if (targetRole === 'user') {
                try { userService.killUser(existing.username); } catch (e) { request.log.error(e, 'killUser after delete failed'); }
            }
            reply.success(null, 'User deleted');
        } catch (err) {
            reply.error('Failed to delete user', 500, err);
        }
    }

    async updateIsConnected(request: FastifyRequest<{ Params: { id: string }; Body: UpdateUserConnectedInput }>, reply: FastifyReply) {
        try {
            const { id } = request.params;
            const { isConnected } = request.body;

            const existing = await userRepo.findById(id);
            if (!existing) return reply.error('User not found', 404);

            const user = await userService.updateIsConnected(id, isConnected);
            reply.success(user, 'User connection status updated');
        } catch (err) {
            reply.error('Failed to update connection status', 500, err);
        }
    }

    async connect(request: FastifyRequest<{ Body: ConnectUsersInput }>, reply: FastifyReply) {
        try {
            const { userIds, serverId } = request.body;

            if (!Array.isArray(userIds) || userIds.length === 0) {
                return reply.error("userIds is required", 400);
            }
            if (!serverId) {
                return reply.error("serverId is required", 400);
            }

            const users = await userRepo.findByIds(userIds);

            //detect missing users
            const foundSet = new Set(users.map(u => u._id.toString()));
            const missing = userIds.filter(id => !foundSet.has(id));

            const sent: any[] = [];
            const rejected: any[] = [];

            for (const user of users) {
                const ok = isWithinWorkingHours(user);
                if (!ok) {
                    rejected.push({
                        userId: user._id.toString(),
                        username: user.username,
                        reason: "OUTSIDE_WORKING_HOURS",
                    });
                    continue;
                }

                // send to app via socket (username room)
                const payload = {
                    serverId,
                    user: {
                        id: user._id.toString(),
                        username: user.username,
                        name: user.name,
                        ip: user.ip ?? null,
                        group_id: (user as any).group_id ?? null,
                    },
                };

                const emitted = emitToUsername(user.username, "connect-request", payload);

                sent.push({
                    userId: user._id.toString(),
                    username: user.username,
                    emitted,
                });
            }

            if (missing.length > 0) {
                missing.forEach((id) => rejected.push({ userId: id, reason: "USER_NOT_FOUND" }));
            }

            return reply.success(
                {
                    serverId,
                    totalRequested: userIds.length,
                    totalFound: users.length,
                    sent,
                    rejected,
                },
                "Connect request sent"
            );
        } catch (err) {
            return reply.error("Failed to send connect request", 500, err);
        }
    }

    /**
     * Device binding for the VPN client (Win_client >= v1.4.5).
     * - No deviceId (older client) → allowed (grace period, no lockout during rollout).
     * - User not yet bound → bind this device (first-seen).
     * - Bound + matches → allowed. Bound + differs → refused (ok:false).
     */
    /**
     * Verify a supplied 6-digit code (also confirms enrollment on first use).
     * ok:false carries a `reason` for the Win_client: OTP_INVALID / OTP_REUSED /
     * OTP_LOCKED / TOTP_ENROLL. Includes replay guard (totpLastStep) + lockout.
     */
    private async verifyCode(user: any, code: string): Promise<{ ok: boolean; reason?: string; message?: string }> {
        const username = user.username as string;
        if (!user.totpSecret) {
            return { ok: false, reason: 'TOTP_ENROLL', message: 'Set up 2FA with Google Authenticator.' };
        }
        if (isLockedOut(username)) {
            return { ok: false, reason: 'OTP_LOCKED', message: 'Too many wrong codes. Try again in a few minutes.' };
        }
        let secret = '';
        try { secret = decryptSecret(user.totpSecret); } catch { secret = ''; }
        const step = secret ? verifyTotp(secret, code) : null;
        if (step === null) {
            recordFail(username);
            return { ok: false, reason: 'OTP_INVALID', message: 'Invalid code.' };
        }
        // Replay guard: never accept a code from a step we already consumed.
        // Reported as its own reason (not OTP_INVALID) because the code the user
        // typed IS correct — Authenticator still shows it — and telling them
        // "invalid code" makes it look like the system is broken. Deliberately NOT
        // counted as a failed attempt, so retrying a connect can't trip the lockout.
        if (typeof user.totpLastStep === 'number' && step <= user.totpLastStep) {
            return { ok: false, reason: 'OTP_REUSED', message: 'Code already used — wait for the next one.' };
        }
        clearFails(username);
        if (!user.totpEnrolled) {
            await userRepo.markTotpEnrolled(user._id.toString(), step);
            user.totpEnrolled = true;
        } else {
            await userRepo.setTotpLastStep(user._id.toString(), step);
        }
        user.totpLastStep = step;
        return { ok: true };
    }

    /**
     * TOTP 2FA gate used by BOTH connect (check-server) and the status/watchdog
     * poll (check-user), so neither can be used to bypass the other:
     *   - 2FA off                       → ok.
     *   - a valid `otp` is supplied      → verify it, then OPEN a connect session
     *                                      (so subsequent watchdog polls skip OTP).
     *   - no otp, manual connect         → not ok: a code is required every time the
     *                                      user presses Connect (session ignored).
     *   - no otp but a live session      → ok (background watchdog refresh only).
     *   - no otp and no session          → not ok: reason OTP_REQUIRED / TOTP_ENROLL.
     * (Replaces device binding.)
     */
    private async totpGate(user: any, otp?: string, manual = false): Promise<{ ok: boolean; reason?: string; message?: string }> {
        if (!user?.totpEnabled) return { ok: true };

        const code = (otp ?? '').trim();
        if (code) {
            const r = await this.verifyCode(user, code);
            if (!r.ok) return r;
            const ttlMin = Number(process.env.TOTP_SESSION_TTL_MIN) || 960; // 16h default
            const until = Date.now() + ttlMin * 60_000;
            await userRepo.setTotpSession(user._id.toString(), until);
            user.totpSessionUntil = until;
            return { ok: true };
        }
        // Only the background watchdog may ride the session — pressing Connect
        // always requires a fresh code.
        if (!manual && typeof user.totpSessionUntil === 'number' && user.totpSessionUntil > Date.now()) {
            return { ok: true };
        }
        if (!user.totpSecret || !user.totpEnrolled) {
            return { ok: false, reason: 'TOTP_ENROLL', message: 'Set up 2FA with Google Authenticator.' };
        }
        return { ok: false, reason: 'OTP_REQUIRED', message: 'Enter your Google Authenticator code.' };
    }

    async checkServer(request: FastifyRequest<{ Querystring: CheckServerQuery }>, reply: FastifyReply) {
        try {
            const { username, otp, manual } = request.query;
            if (!username) return reply.error('username is required', 400);

            const user = await userRepo.findByUsernameWithGroupServer(username);
            if (!user) return reply.error('User not found', 404);

            const group = user.group_id as unknown as (GroupDocument & { server?: any }) | null;

            // Enforce working hours (5-min buffer) — no URL outside the window.
            const withinHours = isWithinWorkingHours(user, 5);
            if (!withinHours) {
                return reply.success(
                    { url: '', name: group?.server?.name, reason: 'OUTSIDE_WORKING_HOURS' },
                    'Outside working hours — proxy not issued.'
                );
            }

            // TOTP 2FA gate (replaces device binding). No URL until the code checks out.
            const totp = await this.totpGate(user, otp, manual === '1');
            if (!totp.ok) {
                return reply.success(
                    { url: '', name: group?.server?.name, reason: totp.reason },
                    totp.message ?? 'Two-factor authentication required.'
                );
            }

            const xrayApiUrl = group?.server?.url;
            let proxyUrl = '';

            if (xrayApiUrl) {
                try {
                    proxyUrl = await syncUserToXray(xrayApiUrl, username);
                } catch (e: any) {
                    request.log.error(e, 'Failed to sync user to Xray after retries');
                }
            }

            return reply.success(
                {
                    url: proxyUrl,
                    name: group?.server?.name,
                },
                'Successfully get the user server url.'
            );
        } catch (err) {
            reply.error('Failed to get user server url', 500, err);
        }
    }

    async checkUserStatus(request: FastifyRequest<{ Querystring: CheckServerQuery }>, reply: FastifyReply) {
        try {
            const { username, otp, manual } = request.query;
            if (!username) return reply.error('username is required', 400);

            const user = await userRepo.findByUsernameWithGroupServer(username);
            if (!user) return reply.error('User not found', 404);

            const group = user.group_id as unknown as (GroupDocument & { server?: any }) | null;

            const start_time = group?.start_time;
            const end_time = group?.end_time;
            const xrayApiUrl = group?.server?.url;
            const serverName = group?.server?.name;

            // Effective status = user enabled AND within shift window (5-min buffer).
            // Win_client treats data.status=false as "Outside working hours" and refuses
            // to connect or take screenshots. Same logic enforced periodically by
            // watchdog re-poll — once the shift window closes, next poll returns
            // status=false → Win_client disconnects + stops screenshot service.
            const userEnabled = !!user.status;
            const withinHours = isWithinWorkingHours(user, 5);
            const effectiveStatus = userEnabled && withinHours;

            // TOTP 2FA gate. The Win_client sends a fresh `otp` on a MANUAL connect
            // (opens a session); the watchdog poll sends none and rides that session.
            // No valid otp AND no live session → withhold the URL + tell the client
            // to prompt (OTP_REQUIRED) or enroll (TOTP_ENROLL). This is the same gate
            // as check-server, so check-user cannot be used to skip 2FA.
            const totp = await this.totpGate(user, otp, manual === '1');

            let proxyUrl = '';
            if (xrayApiUrl && effectiveStatus && totp.ok) {
                try {
                    proxyUrl = await syncUserToXray(xrayApiUrl, username);
                } catch (e: any) {
                    request.log.error(e, 'Failed to sync user to Xray after retries');
                }
            }

            return reply.success({
                status: effectiveStatus,
                user_enabled: userEnabled,
                within_hours: withinHours,
                reason: totp.ok ? undefined : totp.reason,
                start_time,
                end_time,
                url: proxyUrl,
                server: serverName,
                user: user?.username,
            });
        } catch (err) {
            reply.error('Failed to get user status & time', 500, err);
        }
    }

    /** Admin action: clear a user's bound device so a new PC can bind on next connect. */
    async resetDevice(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
        try {
            const { id } = request.params;
            const auth = request.authUser;
            const existing = await userRepo.findById(id);
            if (!existing) return reply.error('User not found', 404);

            if (!auth || !canMutate(auth.role)) {
                return reply.error('You do not have permission to reset devices', 403);
            }
            const targetRole = (existing as any).role as UserRole;
            if (!canSeeRole(auth.role, targetRole) || !docWithinScope(auth, (existing.websites ?? []) as any[])) {
                return reply.error('Target is outside your scope', 403);
            }

            await userRepo.clearDeviceId(id);
            reply.success(null, 'Device reset — the next device to connect will be bound.');
        } catch (err) {
            reply.error('Failed to reset device', 500, err);
        }
    }

    /**
     * Public: Win_client fetches the QR (otpauth URI) to enroll 2FA in Google
     * Authenticator. Returns the secret ONLY while enrollment is still pending —
     * once enrolled it refuses (admin must Reset OTP to re-issue).
     */
    async enrollTotp(request: FastifyRequest<{ Querystring: { username?: string } }>, reply: FastifyReply) {
        try {
            const username = (request.query.username ?? '').trim();
            if (!username) return reply.error('username is required', 400);

            // Must resolve to the SAME row check-user/check-server will read, or the
            // secret is written to one duplicate row while the gate reads another and
            // the QR prompt loops forever. See findByUsernameWithGroupServer.
            const user = await userRepo.findByUsernameWithGroupServer(username);
            if (!user) return reply.error('User not found', 404);
            if (!user.totpEnabled) return reply.error('2FA is not enabled for this account', 400);
            if (user.totpEnrolled) return reply.error('2FA is already set up. Ask an admin to Reset OTP to re-enroll.', 409);

            // Create the secret on first request; reuse it on retries so the QR is
            // stable until the user confirms with their first code.
            let secret: string;
            if (user.totpSecret) {
                secret = decryptSecret(user.totpSecret);
            } else {
                secret = generateTotpSecret();
                await userRepo.setTotpSecret(user._id.toString(), encryptSecret(secret));
            }
            const otpauth = buildOtpauthUri(username, secret);
            return reply.success({ otpauth, secret }, 'Scan this with Google Authenticator, then enter a code.');
        } catch (err) {
            reply.error('Failed to start 2FA enrollment', 500, err);
        }
    }

    /** Admin "Reset OTP" — wipe the user's 2FA secret + enrollment so they set it up again. */
    async resetTotp(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
        try {
            const { id } = request.params;
            const auth = request.authUser;
            if (!auth || !['dev', 'it-hardware'].includes(auth.role)) {
                return reply.error('You do not have permission to reset OTP', 403);
            }
            const existing = await userRepo.findById(id);
            if (!existing) return reply.error('User not found', 404);

            if (auth.role === 'it-hardware' && existing.role !== 'user') {
                return reply.error('You do not have permission to reset OTP', 403);
            }
            const targetRole = (existing as any).role as UserRole;
            if (!canSeeRole(auth.role, targetRole) || !docWithinScope(auth, (existing.websites ?? []) as any[])) {
                return reply.error('Target is outside your scope', 403);
            }

            await userRepo.resetTotp(id);
            reply.success(null, 'OTP reset — the user will re-enroll on next connect.');
        } catch (err) {
            reply.error('Failed to reset OTP', 500, err);
        }
    }
}
