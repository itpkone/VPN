import ServerModel, { IServer } from '../models/server.model';
import { CreateServerInput, UpdateServerInput } from '../contracts/server.contracts';

export class ServerService {
    async create(input: CreateServerInput): Promise<IServer> {
        const doc = new ServerModel({
            name: input.name.trim(),
            domain: input.domain.trim(),
            ip: input.ip.trim(),
            port: input.port ?? 8443,
            mongoUser: input.mongoUser,
            mongoPass: input.mongoPass,
            status: 'pending',
        });
        return doc.save();
    }

    async update(id: string, updates: UpdateServerInput): Promise<IServer | null> {
        const $set: Record<string, unknown> = {};

        if (updates.name !== undefined) $set.name = updates.name.trim();
        if (updates.url !== undefined) $set.url = updates.url;
        if (updates.ip !== undefined) $set.ip = updates.ip;
        if (updates.domain !== undefined) $set.domain = updates.domain;
        if (updates.port !== undefined) $set.port = updates.port;
        if (updates.mongoUser !== undefined) $set.mongoUser = updates.mongoUser;
        if (updates.mongoPass !== undefined) $set.mongoPass = updates.mongoPass;
        if (updates.status !== undefined) $set.status = updates.status;

        return ServerModel.findOneAndUpdate(
            { _id: id },
            { $set },
            { new: true }
        ).exec();
    }

    async delete(id: string): Promise<void> {
        await ServerModel.findByIdAndDelete(id).exec();
    }
}
