import jwt from 'jsonwebtoken';
import { UserRepository } from '../repositories/user.repository';
import { WebsiteRepository } from '../repositories/website.repository';
import { LoginInput, UserLoginInput } from '../contracts/auth.contracts';
import { UserDocument, UserRole } from '../models/user.model';
import { UserService } from './user.service';
import { GroupDocument } from '../models/group.model';
import { hasGlobalWebsiteAccess } from '../utils/rank';
import { hashPassword, isPasswordHash, verifyPassword } from '../utils/password';
import { UserModel } from '../models/user.model';
import { AdminAccountModel, separateAdminAccounts } from '../models/adminAccount.model';

function getJwtSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('JWT_SECRET is not set');
    }
    return secret;
}

export class AuthService {
    private userRepo: UserRepository;
    private websiteRepo: WebsiteRepository;
    private userService: UserService;

    constructor() {
        this.userRepo = new UserRepository();
        this.websiteRepo = new WebsiteRepository();
        this.userService = new UserService(this.userRepo);
    }

    // ============================================
    // PUBLIC AUTH METHODS
    // ============================================

    async adminLogin(input: LoginInput, ip: string) {
        // Unified model: every backend account lives in the User collection with
        // a role. `user` (VPN-only) cannot log in; trainer/leader/manager/oa/dev can.
        const account = await this.userRepo.findBackendByUsername(input.username);
        // status tracks VPN/work availability, not permission to log in.
        if (!account) {
            throw new Error('Invalid username or password');
        }

        if (!await verifyPassword(account.password, input.password)) throw new Error('Invalid username or password');
        if (!isPasswordHash(account.password)) {
            const filter = { _id: account._id, password: account.password };
            const update = { $set: { password: await hashPassword(input.password) } };
            if (separateAdminAccounts()) await AdminAccountModel.updateOne({ ...filter, accountVersion: 2 }, update).exec();
            else await UserModel.updateOne(filter, update).exec();
        }

        // PRIVACY: do NOT persist the client's real IP (see updateUserIPIfChanged).
        const token = this.generateToken(account);

        const websites = await this.websiteRepo.findAll(
            hasGlobalWebsiteAccess(account.role) ? undefined : (account.websites ?? []).map(String)
        );

        return {
            token,
            user: this.toSafeUser(account, ip),
            websites,
        };
    }

    async vpnLogin(input: UserLoginInput, ip: string) {
        // Any role may use the VPN app — match by username (the unique login key),
        // not by role=user.
        const user = await this.userRepo.findAnyByUsername(input.username);
        if (!user) {
            throw new Error('Invalid username or password');
        }

        // Future password check:
        // this.ensurePassword(user.password, input.password);

        // PRIVACY: do NOT persist the client's real IP (see updateUserIPIfChanged).
        const token = this.generateToken(user, separateAdminAccounts() ? 'user' : user.role);

        return {
            token,
            user: { ...this.toSafeUser(user, ip), ...(separateAdminAccounts() ? { role: 'user' } : {}) },
        };
    }

    // ============================================
    // INTERNAL METHODS
    // ============================================

    private ensurePassword(stored: string, provided: string) {
        // Later: bcrypt.compare()
        if (stored !== provided) {
            throw new Error('Invalid username or password');
        }
    }

    // PRIVACY: real client IP is deliberately NOT persisted so a seized/subpoenaed
    // server holds no real-IP↔account mapping. Kept as a no-op for signature stability.
    private async updateUserIPIfChanged(_user: UserDocument, _ip: string) {
        return;
    }

    private generateToken(user: UserDocument, role: UserRole = user.role) {
        return jwt.sign(
            {
                sub: user._id.toString(),
                username: user.username,
                role,
            },
            getJwtSecret(),
            { expiresIn: '1d' }
        );
    }

    private toSafeUser(user: UserDocument, ip: string) {
        const group = (user as any).group_id as GroupDocument | null | undefined;

        // Prefer group time if exists, else fallback to user's
        const startRaw = (group && typeof (group as any) === 'object')
            ? (group.start_time ?? null)
            : ((user as any).start_time ?? null);

        const endRaw = (group && typeof (group as any) === 'object')
            ? (group.end_time ?? null)
            : ((user as any).end_time ?? null);

        const start_time = typeof startRaw === 'string' ? startRaw.trim() : '';
        const end_time = typeof endRaw === 'string' ? endRaw.trim() : '';

        return {
            _id: user._id.toString(),
            username: user.username,
            name: user.name,
            role: user.role,
            ip,
            start_time,
            end_time,
            websites: (user.websites ?? []).map((id) => id.toString()),
            status: user.status,
            createdAt: (user as any).createdAt,
            updatedAt: (user as any).updatedAt,
        };
    }
}
