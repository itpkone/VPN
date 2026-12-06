import { Schema, model, Document, Types } from 'mongoose';

export interface WebsiteDocument extends Document {
    name: string;
    createdAt: Date;
    updatedAt: Date;
}

const WebsiteSchema = new Schema<WebsiteDocument>(
    {
        name: { type: String, required: true },
    },
    { timestamps: true }
);

export const WebsiteModel = model<WebsiteDocument>('Website', WebsiteSchema, 'Website');
