import { UserModel, UserDocument, UserRole } from '../models/user.model';
import { AdminAccountModel, separateAdminAccounts } from '../models/adminAccount.model';
import { UserRepository } from '../repositories/user.repository';
import { CreateUserInput, UpdateUserInput } from '../contracts/user.contracts';
import { Types } from 'mongoose';
import { hashPassword } from '../utils/password';
import { isWithinWorkingHours } from '../utils/workingHours';
import { getServerList } from '../routes/blackList.route';
import { removeUserFromXray } from '../utils/xrayClient';


export class UserService {
    constructor(private userRepo: UserRepository) { }

    async createUser(data: CreateUserInput): Promise<UserDocument> {
        // Unified model: every account (VPN user + backend roles) lives here.
        // Authorization for which role a creator may set is enforced in the
        // controller (utils/rank). This just persists the record — no xray call.
        const AccountModel = separateAdminAccounts() && (data.role ?? 'user') !== 'user' ? AdminAccountModel : UserModel;
        const user = new AccountModel({
            username: data.username,
            name: data.name,
            password: await hashPassword(data.password),
            ip: data.ip ?? null,
            role: data.role ?? 'user',
            start_time: data.start_time ?? null,
            end_time: data.end_time ?? null,
            websites: data.websiteIds ?? [],
            status: data.status ?? false,
            group_id: data.group_id || null,
        });

        return user.save();
    }

    async changeRole(id: string, role: UserRole): Promise<UserDocument | null> {
        return UserModel.findByIdAndUpdate(id, { role }, { new: true }).exec();
    }

    async updateUserIP(id: string, ip: string): Promise<UserDocument | null> {
        return UserModel.findByIdAndUpdate(id, { ip }, { new: true }).exec();
    }

    async updateVpnConfig(username: string, vpn_config: string): Promise<UserDocument | null> {
        return UserModel.findOneAndUpdate({ username }, { vpn_config }, { new: true }).exec();
    }

    async updateUser(id: string, data: UpdateUserInput): Promise<UserDocument | null> {
        // Role changes are allowed in the unified model; the controller enforces
        // who may assign which role (utils/rank).
        const user = await this.userRepo.findManagedById(id);
        if (!user) return null;
        if (separateAdminAccounts() && data.role !== undefined && (user.role === 'user') !== (data.role === 'user')) {
            throw new Error('Create a separate account instead of changing account type');
        }

        // --- PATCH Update: assign only provided fields ---
        const updatableFields: Partial<Record<keyof UpdateUserInput, any>> = {
            username: data.username,
            name: data.name,
            password: data.password === undefined ? undefined : await hashPassword(data.password),
            ip: data.ip,
            role: data.role,
            start_time: data.start_time,
            end_time: data.end_time,
            status: data.status,
            group_id: data.group_id,
            isConnected: data.isConnected,
            totpEnabled: data.totpEnabled,   // admin toggle for Google Authenticator 2FA
            // vpn_config: data.vpn_config,
        };

        // Assign only defined values (avoid overwriting with undefined)
        for (const key in updatableFields) {
            const value = updatableFields[key as keyof UpdateUserInput];
            if (value !== undefined) {
                (user as any)[key] = value;
            }
        }

        // Special handling for websiteIds
        if (data.websiteIds !== undefined) {
            user.websites = data.websiteIds?.map((wid) => new Types.ObjectId(wid)) ?? [];
        }

        // special handling for group_id
        if (data.group_id !== undefined) {
            user.group_id = data.group_id ? new Types.ObjectId(data.group_id) : null;
        }

        const saved = await user.save();

        // A username is not unique in this collection: a person can have both a VPN
        // account (role=user, has group_id) and a role account (leader/manager/dev).
        // The VPN client resolves by username alone, so flipping the 2FA switch on
        // whichever row the admin list shows would silently do nothing for 10 users.
        // The switch is about the person, so apply it to every row with that username.
        if (!separateAdminAccounts() && data.totpEnabled !== undefined) {
            const r = await UserModel.updateMany(
                { username: saved.username, _id: { $ne: saved._id } },
                { $set: { totpEnabled: data.totpEnabled } }
            ).exec();
            if (r.modifiedCount) {
                console.log(`[UserService] 2FA=${data.totpEnabled} propagated to ${r.modifiedCount} duplicate row(s) of "${saved.username}"`);
            }
        }

        return saved;
    }

    async deleteUser(id: string): Promise<void> {
        if (separateAdminAccounts()) {
            const account = await this.userRepo.findManagedById(id);
            if (account && account.role !== 'user' && account instanceof AdminAccountModel) {
                await AdminAccountModel.deleteOne({ _id: id, accountVersion: 2 }).exec();
                return;
            }
        }
        await UserModel.findByIdAndDelete(id).exec();
    }

    async updateAllUserStatuses(): Promise<void> {
        const users = await this.userRepo.findByRole('user');

        if (!users.length) return;

        await Promise.all(
            users.map(user => {
                const within = isWithinWorkingHours(user);
                return UserModel.findByIdAndUpdate(
                    user._id,
                    { status: within },
                    { new: true }
                ).exec();
            })
        );

        console.log(`[UserService] Updated ${users.length} user statuses`);
    }

    async killUser(username: string): Promise<void> {
        try {
            const svrList = await getServerList();
            await Promise.all(
                svrList.map((url) =>
                    removeUserFromXray(url, username).catch((err) => {
                        console.error(`killUser: DELETE failed on ${url} for ${username}`, err?.message);
                    })
                )
            );
        } catch (error: any) {
            console.error(`Failed to kill user connection - ${username}:`, error);
        }
    }

    async assignUsersToGroup(userIds: string[], group: any, scopeFilter: Record<string, any> = {}) {
        return UserModel.updateMany(
            { ...scopeFilter, _id: { $in: userIds } },
            { $set: {
                group_id: group?._id ?? null,
                start_time: group?.start_time ?? null,
                end_time: group?.end_time ?? null
            },
        }
        ).exec();
    }

    async updateIsConnected(id: string, isConnected: boolean): Promise<UserDocument | null> {
        return UserModel.findByIdAndUpdate(
            id,
            { isConnected },
            { new: true }
        ).exec();
    }

    async replaceUsersInGroup(group: any, userIds: string[], scopeFilter: Record<string, any> = {}) {
        const groupObjId = new Types.ObjectId(group._id);
        const userObjIds = userIds.map((id) => new Types.ObjectId(id));

        // 1) Unassign removed users (users currently in this group but not in userIds)
        await UserModel.updateMany(
            { ...scopeFilter, group_id: groupObjId, _id: { $nin: userObjIds } },
            {
                $set: {
                    group_id: null,
                    start_time: null,
                    end_time: null,
                },
            }
        ).exec();

        // 2) Assign provided users to this group
        if (userObjIds.length > 0) {
            await UserModel.updateMany(
                { ...scopeFilter, _id: { $in: userObjIds } },
                { $set: {
                    group_id: groupObjId,
                    start_time: group.start_time,
                    end_time: group.end_time,
                 },
                }
            ).exec();
        }

        return true;
    }

    async removeGroupUsers(group: any, scopeFilter: Record<string, any> = {}) {
        const groupObjId = new Types.ObjectId(group._id);
        await UserModel.updateMany(
            { ...scopeFilter, group_id: groupObjId } ,
            {
                $set : {
                    group_id: null,
                    start_time: null,
                    end_time: null,
                }
            },
        ).exec();
    }

    async checkAssignedUsers(groupId: string | null) {
        if (!groupId) return 0;

        const groupObjId = new Types.ObjectId(groupId);

        return UserModel.countDocuments({ group_id: groupObjId }).exec();
    }
}
