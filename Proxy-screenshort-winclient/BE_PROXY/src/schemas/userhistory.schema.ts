import { Schema, model, Document, Types } from "mongoose";

export interface DNSLogDocument extends Document {
  user: Types.ObjectId;
  server: Types.ObjectId;
  vpnIp: string;
  domain: string;
  timestamp: Date;
}

const DNSLogSchema = new Schema<DNSLogDocument>({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  server: { type: Schema.Types.ObjectId, ref: "Server", required: true, index: true },
  vpnIp: { type: String, required: true },
  domain: { type: String, required: true },
  timestamp: { type: Date, default: Date.now, index: true }
});

// Auto delete after 24 hours
DNSLogSchema.index({ timestamp: 1 }, { expireAfterSeconds: 172800 });

export const DNSLogModel = model<DNSLogDocument>("DNSLog", DNSLogSchema, "DNSLogs");
