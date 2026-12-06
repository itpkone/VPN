import { Schema, model, Document, Types } from "mongoose";

export interface ISetting extends Document {
  _id: Types.ObjectId;
  interval: number;
}

const settingSchema = new Schema<ISetting>({
  interval: { type: Number, required: true, min: 1, max: 86400, validate: Number.isSafeInteger },
}, { timestamps: true });

export const Setting = model<ISetting>("Setting", settingSchema);
