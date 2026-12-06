import { Schema, model, Types } from 'mongoose';
import type { UserDocument } from './user.model';

export const separateAdminAccounts = () => process.env.SEPARATE_ADMIN_ACCOUNTS === 'true';
export interface AdminAccountDocument extends UserDocument {
    accountVersion: number;
    legacyUserId?: Types.ObjectId;
}

// Historical rows are retained but never enabled implicitly. Only reviewed v2
// rows participate in authentication and management after the rollout switch.
const schema = new Schema<AdminAccountDocument>({
    accountVersion: { type: Number, required: true, default: 2, immutable: true },
    legacyUserId: { type: Schema.Types.ObjectId, immutable: true },
    username: { type: String, required: true },
    name: { type: String, required: true },
    password: { type: String, required: true },
    role: { type: String, required: true, enum: ['trainer', 'leader', 'manager', 'oa', 'it-hardware', 'dev'] },
    websites: { type: [Schema.Types.ObjectId], ref: 'Website', default: [] },
    status: { type: Boolean, default: true },
    group_id: { type: Schema.Types.ObjectId, ref: 'Group', default: null },
    start_time: { type: String, default: null },
    end_time: { type: String, default: null },
}, { timestamps: true, autoIndex: false });
schema.index({ username: 1 }, { unique: true, partialFilterExpression: { accountVersion: 2 }, name: 'canonical_admin_username' });
schema.index({ legacyUserId: 1 }, { unique: true, partialFilterExpression: { accountVersion: 2, legacyUserId: { $type: 'objectId' } }, name: 'canonical_admin_legacy_id' });
export const AdminAccountModel = model<AdminAccountDocument>('AdminAccount', schema, 'AdminAccount');
