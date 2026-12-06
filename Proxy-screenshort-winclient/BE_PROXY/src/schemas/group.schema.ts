import { Schema, model, Document, Types } from "mongoose";

export interface GroupDocument extends Document {
    _id: Types.ObjectId;
    name: string;
    start_time?: string | null;
    end_time?: string | null;
    server: Types.ObjectId;
}

const GroupSchema = new Schema<GroupDocument>(
    {
        name: { type: String, required: true, trim: true, unique: true },
        start_time: { type: String, required: false, default: null },
        end_time: { type: String, required: false, default: null },
        server: {
            type: Schema.Types.ObjectId,
            ref: 'Server',
            required: true,
        },
    },
    { timestamps: true }
);

export const GroupModel = model<GroupDocument>('Group', GroupSchema, 'Group');
