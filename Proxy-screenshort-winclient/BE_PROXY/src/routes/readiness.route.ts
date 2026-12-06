import type { FastifyInstance } from 'fastify';
import mongoose from 'mongoose';
import { separateAdminAccounts } from '../models/adminAccount.model';

export default async function readinessRoutes(app: FastifyInstance) {
    app.get('/health/ready', async (_request, reply) => {
        reply.header('Cache-Control', 'no-store');
        try {
            const db = mongoose.connection.db;
            if (mongoose.connection.readyState !== 1 || !db) throw new Error('not_ready');
            await db.command({ ping: 1 }, { timeoutMS: 2000 });
            return { ready: true, release: process.env.RELEASE_ID ?? 'unknown', ...(separateAdminAccounts() ? { accountStorage: 'separate-v2' } : {}) };
        } catch {
            return reply.code(503).send({ ready: false });
        }
    });
}
