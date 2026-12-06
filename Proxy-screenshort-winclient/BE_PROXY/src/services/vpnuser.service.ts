import { UserModel } from "../schemas/user.schema";
import { DNSLogModel } from "../schemas/userhistory.schema";
import { UserIPModel } from "../schemas/userip.schema";

export async function saveVpnIp(username: string, vpnIp: string, serverId: string) {
    try {
        const user = await UserModel.findOne({ username });

        if (!user) {
            return null;
        }
        const updated = await UserIPModel.findOneAndUpdate(
            { user: user._id, server: serverId },
            { $set: { vpnIp } },
            { upsert: true, new: true }
        );
        return updated;
    } catch (err) {
        console.error("saveVpnIp error:", err);
        return null;
    }
}

export async function saveDNSLogBatch(list: { ip: string, domain: string }[], serverId: string) {
    if (list.length === 0) return;
    const ipList = [...new Set(list.map((i) => i.ip))];
    const users = await UserIPModel.find({
        vpnIp: { $in: ipList },
        server: serverId
    });

    const userMap = new Map(users.map((u) => [u.vpnIp, u.user]));

    const toInsert = list.map((item) => {
        const userId = userMap.get(item.ip);
        if (!userId) return null;
        return {
            user: userId,
            server: serverId,
            vpnIp: item.ip,
            domain: item.domain,
            timestamp: new Date(),
        };
    }).filter(Boolean);

    if (toInsert.length > 0) {
        await DNSLogModel.insertMany(toInsert);
    }
}