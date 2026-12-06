import { TrafficModel, TrafficDocument } from '../schemas/traffic.schema';

export class TrafficRepository {
    findLatest(): Promise<TrafficDocument | null> {
        return TrafficModel.findOne().sort({ timestamp: -1 }).exec();
    }

    findAll(): Promise<TrafficDocument[]> {
        return TrafficModel.find().sort({ timestamp: -1 }).exec();
    }

    findByRange(start: Date, end: Date): Promise<TrafficDocument[]> {
        return TrafficModel.find({
            timestamp: { $gte: new Date(start), $lte: new Date(end) },
        })
            .sort({ timestamp: 1 })
            .exec();
    }
}
