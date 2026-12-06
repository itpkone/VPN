import { UserModel, UserDocument, UserRole } from '../models/user.model';
import { AdminAccountModel, separateAdminAccounts } from '../models/adminAccount.model';
import { BACKEND_ROLES } from '../utils/rank';
import mongoose from "mongoose";
import { AuthScope, websiteScopeFilter } from '../utils/scope';

export class UserRepository {
    findAll(): Promise<UserDocument[]> {
        return UserModel.find().exec();
    }

    /**
     * Login lookup: a backend-capable account (trainer/leader/manager/oa/dev)
     * by username. `user` (VPN-only) is excluded — it cannot log in to the
     * backend.
     */
    findBackendByUsername(username: string): Promise<UserDocument | null> {
        if (separateAdminAccounts()) return AdminAccountModel.findOne({ username, accountVersion: 2, role: { $in: BACKEND_ROLES } }).exec();
        return UserModel.findOne({ username, role: { $in: BACKEND_ROLES } }).exec();
    }

    findAccountByUsername(username: string, role: UserRole): Promise<UserDocument | null> {
        return separateAdminAccounts() && role !== 'user' ? this.findBackendByUsername(username) : this.findAnyByUsername(username);
    }

    async findManagedById(id: string): Promise<UserDocument | null> {
        const user = await this.findById(id);
        if (user || !separateAdminAccounts() || !mongoose.isValidObjectId(id)) return user;
        return AdminAccountModel.findOne({ _id: id, accountVersion: 2 }).exec();
    }

    /**
     * Flexible account list — the caller passes a filter already combining
     * website scope ∩ rank-visible roles (see utils/scope.accountScopeFilter).
     */
    findAccounts(filter: Record<string, any>): Promise<UserDocument[]> {
        return UserModel.find(filter)
            .select('-password')
            .populate({ path: 'group_id', populate: { path: 'server', select: 'name' } })
            .exec();
    }

    /**
     * Server-side paginated + de-duplicated account list.
     *
     * A username can have >1 record (e.g. someone who is both a dashboard `dev`
     * and a VPN `user`). We collapse to ONE row per username, keeping the
     * highest-rank record (matches the old client-side de-dupe), then paginate.
     * `$facet` returns the current page + the deduped total in a single round-trip.
     */
    async findAccountsPagedDeduped(
        match: Record<string, any>,
        skip: number,
        limit: number,
        accountType?: 'user' | 'admin'
    ): Promise<{ data: UserDocument[]; total: number }> {
        const accountModel = separateAdminAccounts() && accountType === 'admin' ? AdminAccountModel : UserModel;
        const effectiveMatch = accountModel === AdminAccountModel ? { ...match, accountVersion: 2 } : match;
        const facet = await accountModel.aggregate([
            { $match: effectiveMatch },
            {
                $addFields: {
                    _rank: {
                        $switch: {
                            branches: [
                                { case: { $eq: ['$role', 'dev'] }, then: 6 },
                                { case: { $eq: ['$role', 'oa'] }, then: 5 },
                                { case: { $eq: ['$role', 'manager'] }, then: 4 },
                                { case: { $eq: ['$role', 'leader'] }, then: 3 },
                                { case: { $eq: ['$role', 'admin'] }, then: 3 },
                                { case: { $eq: ['$role', 'trainer'] }, then: 2 },
                            ],
                            default: 1,
                        },
                    },
                },
            },
            { $sort: { _rank: -1, _id: 1 } },
            { $group: { _id: '$username', doc: { $first: '$$ROOT' } } },
            { $replaceRoot: { newRoot: '$doc' } },
            { $project: { password: 0, _rank: 0 } },
            {
                $facet: {
                    data: [{ $sort: { username: 1 } }, { $skip: skip }, { $limit: limit }],
                    total: [{ $count: 'count' }],
                },
            },
        ]);

        const data = (facet[0]?.data ?? []) as UserDocument[];
        const total = facet[0]?.total?.[0]?.count ?? 0;
        // Aggregation returns plain objects — hydrate the group/server refs.
        await UserModel.populate(data, {
            path: 'group_id',
            match: match.websites ? { websites: match.websites } : {},
            populate: { path: 'server', select: 'name' },
        });
        return { data, total };
    }

    findById(id: string): Promise<UserDocument | null> {
        // Guard malformed ids so callers get a clean 404 instead of a 500 CastError.
        if (!mongoose.isValidObjectId(id)) return Promise.resolve(null);
        return UserModel.findById(id).populate('group_id').exec();
    }

    findByRole(role: UserRole, site?: string, scopeWebsites?: string[]): Promise<UserDocument[]> {
        const query: any = { role };
        if (scopeWebsites !== undefined) {
            // Scoped admin: restrict to their websites; honour an in-scope site filter.
            query.websites = (site && scopeWebsites.includes(site))
                ? site
                : { $in: scopeWebsites };
        } else if (site) {
            query.websites = site;
        }
        return UserModel.find(query).populate({
            path: 'group_id', match: query.websites ? { websites: query.websites } : {},
            populate: { path: 'server', select: 'name' },
        }).exec();
    }

    findByUsername(username: string): Promise<UserDocument | null> {
        // Match by username across all roles (usernames are the unique login key).
        return UserModel.findOne({ username }).populate('group_id').exec();
    }

    /** Any account with this username, regardless of role (username = login key). */
    findAnyByUsername(username: string): Promise<UserDocument | null> {
        return UserModel.findOne({ username }).exec();
    }

    /** Bind a device fingerprint to a user (first-seen device binding). */
    async bindDeviceId(id: string, deviceId: string): Promise<void> {
        await UserModel.updateOne({ _id: id }, { $set: { deviceId } }).exec();
    }

    /** Clear a user's bound device (admin "reset device" — lets a new PC bind). */
    async clearDeviceId(id: string): Promise<void> {
        await UserModel.updateOne({ _id: id }, { $set: { deviceId: null } }).exec();
    }

    // ─── TOTP 2FA ──────────────────────────────────────────────────────────
    /** Store a freshly generated (encrypted) TOTP secret; enrollment not yet confirmed. */
    async setTotpSecret(id: string, encryptedSecret: string): Promise<void> {
        await UserModel.updateOne(
            { _id: id },
            { $set: { totpSecret: encryptedSecret, totpEnrolled: false, totpLastStep: null } }
        ).exec();
    }

    /** Mark enrollment confirmed (first valid code) and record its time-step. */
    async markTotpEnrolled(id: string, step: number): Promise<void> {
        await UserModel.updateOne({ _id: id }, { $set: { totpEnrolled: true, totpLastStep: step } }).exec();
    }

    /** Advance the replay guard after a valid code on an already-enrolled account. */
    async setTotpLastStep(id: string, step: number): Promise<void> {
        await UserModel.updateOne({ _id: id }, { $set: { totpLastStep: step } }).exec();
    }

    /** Open a 2FA "connect session" (epoch ms) so watchdog polls skip the OTP prompt. */
    async setTotpSession(id: string, until: number): Promise<void> {
        await UserModel.updateOne({ _id: id }, { $set: { totpSessionUntil: until } }).exec();
    }

    /** Admin "Reset OTP" — wipe the secret + enrollment + session so the user re-enrolls. */
    async resetTotp(id: string): Promise<void> {
        // Reset by username, not _id — duplicate usernames mean the enrolment may
        // live on a different row than the one the admin clicked (see UserService.update).
        const target = await UserModel.findById(id).select("username role").exec();
        // Never reset an administrator account sharing the VPN username.
        const filter = target ? { username: target.username, role: target.role } : { _id: id };
        await UserModel.updateMany(
            filter,
            { $set: { totpSecret: null, totpEnrolled: false, totpLastStep: null, totpSessionUntil: null } }
        ).exec();
    }

    findByUsernameAndRole(username: string, role: UserRole): Promise<UserDocument | null> {
        return UserModel.findOne({ username, role }).populate('group_id').exec();
    }

    findByIds(ids: string[]): Promise<UserDocument[]> {
        const objIds = ids.map((id) => new mongoose.Types.ObjectId(id));
        return UserModel.find({ _id: { $in: objIds } })
            .select('-password')
            .populate('group_id')
            .exec();
    }

    findUnassignedUsers(role: UserRole = 'user', site?: string, scopeWebsites?: string[]): Promise<UserDocument[]> {
        const query: any = { group_id: null, role };

        if (scopeWebsites !== undefined) {
            query.websites = (site && scopeWebsites.includes(site))
                ? site
                : { $in: scopeWebsites };
        } else if (site) {
            query.websites = site;
        }

        return UserModel.find(query)
            .select('-password')
            .populate('group_id')
            .exec();
    }

    async findByUsernameWithGroupServer(username: string): Promise<UserDocument | null> {
        // Any role may use the VPN app (not just role=user). When a username has
        // more than one record, prefer the one that actually carries a group
        // (its VPN config / server); otherwise fall back to any record.
        const populate = { path: 'group_id', populate: { path: 'server' } } as any;
        const withGroup = await UserModel.findOne({ username, group_id: { $ne: null } })
            .populate(populate)
            .exec();
        if (withGroup) return withGroup;
        return UserModel.findOne({ username }).populate(populate).exec();
    }

    /**
     * Aggregate counts for the dashboard summary card.
     * - byRole: counts grouped by role
     * - connectedUserCount: how many users (role=user) are currently
     *   marked isConnected=true. Note this depends on client check-ins
     *   so it can lag/miss; the FE supplements it with live xray active_users.
     */
    async getStats(auth?: AuthScope): Promise<{
        total: number;
        byRole: Record<string, number>;
        connectedUserCount: number;
    }> {
        const match = { ...websiteScopeFilter(auth), role: 'user' };
        const [byRoleAgg, total, connectedUserCount] = await Promise.all([
            UserModel.aggregate([
                { $match: match },
                { $group: { _id: '$role', count: { $sum: 1 } } },
            ]),
            UserModel.countDocuments(match),
            UserModel.countDocuments({ ...match, isConnected: true }),
        ]);
        const byRole: Record<string, number> = {};
        for (const row of byRoleAgg) {
            byRole[row._id ?? 'unknown'] = row.count;
        }
        return { total, byRole, connectedUserCount };
    }
}
