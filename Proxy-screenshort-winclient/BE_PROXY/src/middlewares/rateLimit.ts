import { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Simple in-memory sliding-window rate limiter.
 * Protects public endpoints (check-user) from enumeration/brute-force.
 * Per-IP bucket; use a distributed limiter (Redis) when running multi-instance.
 */

interface Bucket {
    timestamps: number[];
}

const buckets = new Map<string, Bucket>();

export interface RateLimitOptions {
    /** Max requests allowed per window */
    max: number;
    /** Window size in milliseconds */
    windowMs: number;
    /**
     * Bucket per (IP + username) instead of per IP alone. Whole offices sit
     * behind one NAT address, and 2FA turned one connect into 2-3 requests, so
     * a pure per-IP bucket starts returning 429 when a shift logs in together.
     * Keying in the username isolates users from each other; brute-forcing a
     * single account is still blocked by the per-account OTP lockout.
     */
    perUser?: boolean;
}

export function rateLimit(opts: RateLimitOptions) {
    return async (req: FastifyRequest, reply: FastifyReply) => {
        const ip = req.ip || 'unknown';
        const username = opts.perUser
            ? String((req.body as { username?: string } | undefined)?.username ?? (req.query as { username?: string } | undefined)?.username ?? '').trim().toLowerCase()
            : '';
        const key = username ? ip + '|' + username : ip;
        const now = Date.now();
        const cutoff = now - opts.windowMs;

        let bucket = buckets.get(key);
        if (!bucket) {
            bucket = { timestamps: [] };
            buckets.set(key, bucket);
        }

        bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

        if (bucket.timestamps.length >= opts.max) {
            const retryAfter = Math.ceil(
                (bucket.timestamps[0] + opts.windowMs - now) / 1000
            );
            reply.header('Retry-After', String(retryAfter));
            return reply.code(429).send({
                status: 'error',
                message: 'Too many requests',
                retryAfter,
            });
        }

        bucket.timestamps.push(now);
    };
}

// Cleanup old buckets every 10 min to avoid memory leak
setInterval(() => {
    const cutoff = Date.now() - 15 * 60 * 1000;
    for (const [key, bucket] of buckets) {
        if (bucket.timestamps.every((t) => t < cutoff)) {
            buckets.delete(key);
        }
    }
}, 10 * 60 * 1000).unref?.();
