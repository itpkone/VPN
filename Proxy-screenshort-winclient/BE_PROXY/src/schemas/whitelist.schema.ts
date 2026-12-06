import { Schema, model, Document } from 'mongoose';

export interface WhitelistDocument extends Document {
    ip: string;
    note?: string;
}

const WhitelistSchema = new Schema<WhitelistDocument>(
    {
        ip: { type: String, required: true, unique: true },
        note: { type: String, required: false, default: null },
    },
    { timestamps: true }
);

export const WhitelistModel = model<WhitelistDocument>(
    'Whitelist',
    WhitelistSchema,
     'Whitelist',
);
