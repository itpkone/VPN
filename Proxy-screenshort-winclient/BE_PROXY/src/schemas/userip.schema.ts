import { Schema, model, Document, Types } from 'mongoose';

export interface UserIPDocument extends Document {
    user: Types.ObjectId;
    server: Types.ObjectId;
    vpnIp?: string | null;
}

const UserIPSchema = new Schema<UserIPDocument>(
    {
        user: {
            type: Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            // unique: true,
        },
        server: {
            type: Schema.Types.ObjectId,
            ref: 'Server',
            required: true,
            // unique: true
        },
        vpnIp: { type: String, required: true },
    },
    { timestamps: true }
);

UserIPSchema.index({ user: 1, server: 1 }, { unique: true });

export const UserIPModel = model<UserIPDocument>('UserIP', UserIPSchema, 'UserIP');