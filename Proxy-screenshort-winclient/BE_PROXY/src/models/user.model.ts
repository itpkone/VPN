import { Schema, model, Document, Types } from 'mongoose';
import { GroupDocument } from './group.model';

export type UserRole = 'user' | 'admin' | 'dev' | 'manager' | 'oa' | 'trainer' | 'leader' | 'it-hardware';

export interface UserDocument extends Document {
    _id: Types.ObjectId;
    oaEmployeeId?: string;
    // OA source schedule only; VPN access continues to use existing runtime fields.
    oaShift?: { id: string; name: string; start: string; end: string } | null;
    username: string;
    password: string;
    name: string;
    ip?: string | null;
    role: UserRole;
    start_time?: string | null;
    end_time?: string | null;
    vpn_config?: string | null;
    websites?: Types.ObjectId[] | null;
    group_id?: Types.ObjectId | GroupDocument | null;
    status: boolean;
    isConnected: boolean;
    // Device binding for the VPN client: the first device (hashed Windows
    // MachineGuid) that connects gets bound here; other devices are refused a
    // proxy URL until an admin resets it. null = not yet bound (free to bind).
    // DEPRECATED — no longer enforced (replaced by TOTP 2FA below); kept so old
    // clients can keep sending it harmlessly and old rows don't need migration.
    deviceId?: string | null;
    // TOTP 2FA (Google Authenticator). When totpEnabled, a valid 6-digit code is
    // required at connect (checkServer) before a proxy URL is issued.
    totpEnabled?: boolean;           // admin switch: is 2FA required for this account?
    totpSecret?: string | null;      // encrypted base32 secret (see utils/totp)
    totpEnrolled?: boolean;          // has the user scanned the QR + confirmed once?
    totpLastStep?: number | null;    // last accepted TOTP time-step (replay guard)
    // Epoch ms until which a valid OTP'd connect lets the background watchdog poll
    // refresh the proxy URL WITHOUT re-prompting. A manual connect always sends a
    // fresh OTP; this only spares the auto-reconnect path. null/past = must OTP.
    totpSessionUntil?: number | null;
}

const UserSchema = new Schema<UserDocument>(
    {
        // Unique: username is the only login key — the VPN client sends nothing
        // else, and adminLogin looks up by it too. Ten accounts once existed twice
        // (a VPN row plus a backend-role row), which made per-user settings land on
        // whichever row a given query happened to return first.
        oaEmployeeId: { type: String, required: false },
        oaShift: {
            type: new Schema({
                id: { type: String, required: true }, name: { type: String, required: true },
                start: { type: String, required: true }, end: { type: String, required: true },
            }, { _id: false, id: false }),
            required: false,
        },
        username: { type: String, required: true, unique: true },
        name: { type: String, required: true },
        password: { type: String, required: true },
        ip: { type: String, required: false, default: null },
        role: { type: String, enum: ['user', 'admin', 'dev', 'manager', 'oa', 'trainer', 'leader', 'it-hardware'], default: 'user' },
        start_time: { type: String, required: false, default: null },
        end_time: { type: String, required: false, default: null },
        vpn_config: { type: String, required: false, default: null },
        websites: {
            type: [Schema.Types.ObjectId],
            ref: 'Website',
            required: false,
            default: [],
        },
        group_id: {
            type: Schema.Types.ObjectId,
            ref: 'Group',
            required: false,
            default: null,
            index: true,
        },
        status: { type: Boolean, default: false },
        isConnected: { type: Boolean, default: false, index: true },
        deviceId: { type: String, required: false, default: null },
        // Defaults ON: 2FA is required for every account, so a newly created
        // member must not silently skip it. Seven accounts created right after
        // the fleet-wide enable had it off for exactly that reason.
        totpEnabled: { type: Boolean, default: true },
        totpSecret: { type: String, required: false, default: null },
        totpEnrolled: { type: Boolean, default: false },
        totpLastStep: { type: Number, required: false, default: null },
        totpSessionUntil: { type: Number, required: false, default: null },
    },
    { timestamps: true }
);

UserSchema.index({ oaEmployeeId: 1 }, { unique: true, partialFilterExpression: { oaEmployeeId: { $type: 'string' } } });

export const UserModel = model<UserDocument>('User', UserSchema, 'User');
