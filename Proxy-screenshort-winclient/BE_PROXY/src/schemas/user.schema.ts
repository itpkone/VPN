import { Schema, model, Document, Types } from 'mongoose';
import { GroupDocument } from './group.schema';

export type UserRole = 'user' | 'admin';

export interface UserDocument extends Document {
    _id: Types.ObjectId;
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
}

const UserSchema = new Schema<UserDocument>(
    {
        username: { type: String, required: true },
        name: { type: String, required: true },
        password: { type: String, required: true },
        ip: { type: String, required: false, default: null },
        role: { type: String, enum: ['user', 'admin'], default: 'user' },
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
    },
    { timestamps: true }
);

export const UserModel = model<UserDocument>('User', UserSchema, 'User');
