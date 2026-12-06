import { FastifyReply, FastifyRequest } from 'fastify';
import { TrafficRepository } from '../repositories/traffic.repository';
import { getBangkokNow, getBangkokDayRange } from '../utils/time';
import { TrafficModel } from '../schemas/traffic.schema';

const trafficRepo = new TrafficRepository();

export class TrafficController {
    async graph(request: FastifyRequest, reply: FastifyReply) {
        try {
            // Step 1: Get Bangkok current time
            const nowBkk = getBangkokNow();

            // Step 2: Convert to YYYY-MM-DD string
            const y = nowBkk.getFullYear();
            const m = String(nowBkk.getMonth() + 1).padStart(2, '0');
            const d = String(nowBkk.getDate()).padStart(2, '0');
            const todayStr = `${y}-${m}-${d}`;

            // Step 3: Convert Bangkok's "today" into UTC start/end boundaries
            const { start, end } = getBangkokDayRange(todayStr);

            // Step 4: Query MongoDB (using UTC start/end)
            console.log("start and end", { start, end })
            const records = await trafficRepo.findByRange(start, end);

            // Step 5: Format response
            const data = records.map((r) => ({
                timestamp: r.timestamp,
                bytesReceived: r.bytesReceived,
                bytesSent: r.bytesSent,
            }));

            return reply.success(data);
        } catch (err) {
            return reply.error('Failed to load traffic graph data', 500, err);
        }
    }
}
