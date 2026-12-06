import { FastifyRequest, FastifyReply } from 'fastify';
import { WhitelistRepository } from '../repositories/whitelist.repository';
import { env } from '../env';

const repo = new WhitelistRepository();

const checkIp = async (ip: string) => {
    try {
        const res = await fetch(`https://ip-mm.781243555.com/ips/check/${ip}`);
        if (!res.ok) return false;
        const data = await res.json();
        console.log("data", data);

        return data.success && data.data === true;
    } catch {
        return false;
    }
};

export async function ipWhitelist(
    request: FastifyRequest,
    reply: FastifyReply
) {
    const ip = request.headers['cf-connecting-ip'] as string || request.ip;
    const allowed = await checkIp(ip);
    if (!allowed && env.NODE_ENV !== 'local') {
        return reply.error(`Your IP ${ip} is not allowed`, 403);
    }
}

export default ipWhitelist;