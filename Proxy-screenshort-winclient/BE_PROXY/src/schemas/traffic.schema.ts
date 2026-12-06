import { Schema, model, Document } from 'mongoose';

export interface TrafficDocument extends Document {
    timestamp: Date;
    bytesReceived: number;
    bytesSent: number;
}

const TrafficSchema = new Schema<TrafficDocument>(
    {
        timestamp: { type: Date, required: true },
        bytesReceived: { type: Number, required: true },
        bytesSent: { type: Number, required: true },
    },
    { timestamps: true }
);

export const TrafficModel = model<TrafficDocument>('Traffic', TrafficSchema, 'Traffic');
