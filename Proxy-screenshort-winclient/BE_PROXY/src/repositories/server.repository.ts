import ServerModel, { IServer } from "../models/server.model";

export class ServerRepository {
    findAll(): Promise<IServer[]> {
        return ServerModel.find().exec();
    }

    findActiveByIp(ip: string): Promise<IServer | null> {
        return ServerModel.findOne({ ip }).exec();
    }

    findById(id: string): Promise<IServer | null> {
        return ServerModel.findById(id).exec();
    }
}
