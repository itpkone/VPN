import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import path from 'path';
import apiResponse from './plugins/apiResponse';
import registerRoutes from './routes';
import { connectMongo } from './db/mongo';
import { env } from './env';
import { ensureDefaultAdmin } from './helpers/ensureDefaultAdmin';
import { startCleanScreenshotCron } from './cron/cleanScreenshot.cron';
import { rolloutOptions, runStartupTasks } from './utils/safeRollout';

const app = Fastify({ logger: true, trustProxy: true });

const start = async () => {
  try {
    await connectMongo();

    const frontendOrigins = new Set([
      'https://okproxy-v2.pages.dev',
      'https://ok-vpn.okacework.com',
      ...(process.env.CORS_ALLOWED_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean),
    ]);

    await app.register(cors, {
      origin: (origin, cb) => {
        // ไม่มี origin (เช่น curl / Postman) => ปล่อยผ่าน
        if (!origin) return cb(null, true);

        const isLocalhost = /^https?:\/\/localhost(:\d+)?$/.test(origin);
        if (isLocalhost || frontendOrigins.has(origin)) {
          return cb(null, true);
        }

        // origin อื่นไม่ให้ผ่าน
        cb(new Error('Not allowed by CORS'), false);
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
    });
    app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });

    // Rate limit — per-route overrides for sensitive endpoints set in their own route files
    // Default: 300 req/min per IP (generous since this serves screenshot uploads + check-user polls)
    await app.register(rateLimit, {
      global: true,
      max: 300,
      timeWindow: '1 minute',
      allowList: (req: any) => {
        // Internal health polling / static assets — don't rate-limit
        return req.url.startsWith('/assets/') || req.url === '/health';
      },
    });

    app.register(apiResponse);
    await app.register(fastifyStatic, {
      root: path.join(process.cwd(), 'public'),
      prefix: '/assets/',
      decorateReply: false,
    });
    app.register(registerRoutes);

    // 🚀 ทำงานเมื่อเซิฟพร้อมแล้ว
    app.addHook('onReady', async () => {
      await runStartupTasks(rolloutOptions(), ensureDefaultAdmin, startCleanScreenshotCron);
    });

    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`Server running at http://${env.HOST}:${env.PORT}`);

  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

start();
