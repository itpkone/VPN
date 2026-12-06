import { Schema, model, Document, Types } from "mongoose";

export interface GroupDocument extends Document {
    _id: Types.ObjectId;
    oaKey?: string;
    name: string;
    start_time?: string | null;
    end_time?: string | null;
    server: Types.ObjectId;
    websites?: Types.ObjectId[] | null;
}

const GroupSchema = new Schema<GroupDocument>(
    {
        oaKey: { type: String, required: false },
        name: { type: String, required: true, trim: true, unique: true },
        start_time: { type: String, required: false, default: null },
        end_time: { type: String, required: false, default: null },
        server: {
            type: Schema.Types.ObjectId,
            ref: 'Server',
            required: true,
        },
        websites: {
            type: [Schema.Types.ObjectId],
            ref: 'Website',
            required: false,
            default: [],
        },
    },
    { timestamps: true }
);

GroupSchema.index({ oaKey: 1 }, { unique: true, partialFilterExpression: { oaKey: { $type: 'string' } } });

export const GroupModel = model<GroupDocument>('Group', GroupSchema, 'Group');
