import { Types } from "mongoose";
import ServerModel from "../models/server.model";
import { GroupModel, GroupDocument } from "../models/group.model";

export class GroupRepository {
    findAll(): Promise<GroupDocument[]> {
        return GroupModel.find().sort({ createdAt: -1 }).populate('server').exec();
    }

    findById(id: string, scopeWebsites?: string[]): Promise<GroupDocument | null> {
        return GroupModel.findById(id).populate({
            path: 'server', select: scopeWebsites === undefined ? undefined : 'name',
        }).exec();
    }

    findByName(name: string): Promise<GroupDocument | null> {
        return GroupModel.findOne({ name }).populate('server').exec();
    }

    async findAllWithUsers(scopeWebsites?: string[], userFilter: Record<string, any> = {}) {
        const serverCol = ServerModel.collection.name;
        const scopeMatch = scopeWebsites !== undefined
            ? [{ $match: { websites: { $in: scopeWebsites.map((id) => new Types.ObjectId(id)) } } }]
            : [];
        return GroupModel.aggregate([
            { $sort: { name: -1 } },
            ...scopeMatch,
            {
                $lookup: {
                    from: serverCol,
                    localField: 'server',
                    foreignField: '_id',
                    as: 'server',
                    ...(scopeWebsites !== undefined ? { pipeline: [{ $project: { name: 1 } }] } : {}),
                }
            },
            { $unwind: { path: '$server', preserveNullAndEmptyArrays: true } },
            {
                $lookup: {
                    from: 'User',
                    localField: '_id',
                    foreignField: 'group_id',
                    as: 'users',
                    pipeline: [
                        { $match: { ...userFilter, ...(scopeMatch[0]?.$match ?? {}) } },
                        {
                            $project: {
                                _id: 1,
                                name: 1,
                                username: 1
                            }
                        }
                    ]
                }
            }
        ]);
    }
}
