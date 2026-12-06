import mongoose, { Schema, Document } from 'mongoose';

export interface IServer extends Document {
  name: string;
  url: string;
  ip?: string;
  domain?: string;
  port: number;
  mongoUser?: string;
  mongoPass?: string;
  status: 'pending' | 'installing' | 'online' | 'offline';
  installToken?: string | null;
  installTokenExpiresAt?: Date | null;
  installedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const serverSchema: Schema = new Schema<IServer>({
  name: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  url: {
    type: String,
    default: null,
    trim: true,
  },
  ip: {
    type: String,
    default: null,
  },
  domain: {
    type: String,
    default: null,
    trim: true,
  },
  port: {
    type: Number,
    default: 8443,
  },
  mongoUser: {
    type: String,
    default: null,
  },
  mongoPass: {
    type: String,
    default: null,
  },
  status: {
    type: String,
    enum: ['pending', 'installing', 'online', 'offline'],
    default: 'pending',
  },
  installToken: { type: String, default: null, index: true },
  installTokenExpiresAt: { type: Date, default: null },
  installedAt: { type: Date, default: null },
}, {
  timestamps: true,
});

const ServerModel = mongoose.model<IServer>('Server', serverSchema, 'server');

export default ServerModel;