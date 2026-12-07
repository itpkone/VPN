import { Schema, model, Document, Types } from 'mongoose';

export interface IUserScreenFile {
  file: string;
  thumbnail?: string;
}

export interface IUserScreen extends Document {
  _id: Types.ObjectId;
  username: string;
  userId?: Types.ObjectId;
  files: IUserScreenFile[];
  keys: string[];
  createdAt: Date;
  updatedAt: Date;
}

const UserScreenFileSchema = new Schema<IUserScreenFile>(
  {
    file: { type: String, required: true },
    thumbnail: { type: String, required: false },
  },
  { _id: false }
);

const UserScreenSchema = new Schema<IUserScreen>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: false },
    username: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    files: {
      type: [UserScreenFileSchema],
      required: true,
      validate: {
        validator: (v: IUserScreenFile[]) =>
          Array.isArray(v) && v.length > 0,
        message: 'files must contain at least one image',
      },
    },
    keys: {
      type: [String],
      required: true,
      validate: {
        validator: (v: string[]) =>
          Array.isArray(v) && v.length > 0,
        message: 'keys must contain at least one storage reference',
      },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

UserScreenSchema.index({ username: 1, createdAt: -1 });
UserScreenSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 45 });

export const UserScreen = model<IUserScreen>(
  'UserScreen',
  UserScreenSchema,
  'UserScreen'
);
