import { Schema, model } from "mongoose";

export interface IUser {
  user: string;
  uuid: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    user: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    uuid: {
      type: String,
      required: true,
      unique: true,
    },
  },
  { timestamps: true }
);

export const UserModel = model<IUser>("XrayUser", UserSchema, "XrayUser");
