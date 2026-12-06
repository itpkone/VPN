import mongoose, { Schema, Document } from "mongoose";

export interface IBlocklist extends Document {
  domains: string[];
  updatedAt: Date;
}

const BlocklistSchema = new Schema(
  {
    domains: { type: [String], default: [] },
  },
  { timestamps: true }
);

export const BlocklistModel = mongoose.model<IBlocklist>(
  "Blocklist",
  BlocklistSchema
);
