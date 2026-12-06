import { GroupModel, GroupDocument } from "../models/group.model";
import { CreateGroupInput, UpdateGroupInput } from "../contracts/group.contracts";
import { Types } from "mongoose";

export class GroupService {
    async createGroup(data: CreateGroupInput): Promise<GroupDocument> {
        const group = new GroupModel({
            name: data.name,
            start_time: data.start_time ?? null,
            end_time: data.end_time ?? null,
            server: new Types.ObjectId(data.server),
            websites: (data.websiteIds ?? []).map((w) => new Types.ObjectId(w)),
        });

        return group.save();
    }

    async updateGroup(id: string, data: UpdateGroupInput): Promise<GroupDocument | null> {
        return GroupModel.findByIdAndUpdate(
            id,
            {
                ...(data.name !== undefined ? { name: data.name } : {}),
                ...(data.start_time !== undefined ? { start_time: data.start_time } : {}),
                ...(data.end_time !== undefined ? { end_time: data.end_time } : {}),
                ...(data.server !== undefined ? { server: data.server ? new Types.ObjectId(data.server) : null } : {}),
                ...(data.websiteIds !== undefined ? { websites: (data.websiteIds ?? []).map((w) => new Types.ObjectId(w)) } : {}),
            },
            { new: true }
        ).exec();
    }

    async deleteGroup(id: string): Promise<void> {
        await GroupModel.findByIdAndDelete(id).exec();
    }
}
