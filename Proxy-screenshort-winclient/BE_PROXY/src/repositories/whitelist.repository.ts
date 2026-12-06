import { WhitelistModel, WhitelistDocument } from '../schemas/whitelist.schema';

export class WhitelistRepository {
    findAll(): Promise<WhitelistDocument[]> {
        return WhitelistModel.find().exec();
    }

    findActiveByIp(ip: string): Promise<WhitelistDocument | null> {
        return WhitelistModel.findOne({ ip }).exec();
    }

    findById(id: string): Promise<WhitelistDocument | null> {
        return WhitelistModel.findById(id).exec();
    }
}
