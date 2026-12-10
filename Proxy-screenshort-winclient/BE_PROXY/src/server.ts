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

import { loadVpnCheckLimit } from './services/vpnRateLimit.service';
import { trustedProxies } from './utils/trustedProxies';

const app = Fastify({
  logger: true,
  trustProxy: trustedProxies(process.env.TRUSTED_PROXY_CIDRS ?? '127.0.0.1,::1'),
});

const start = async () => {
  try {
    await connectMongo();
    await loadVpnCheckLimit();

    const frontendOrigins = new Set([
      'https://pkoneproxy-admin.x1288.site',
      ...(process.env.CORS_ALLOWED_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean),
    ]);

    await app.register(cors, {
      origin: (origin, cb) => {
        // ไม่มี origin (เช่น curl / Postman) => ปล่อยผ่าน
        if (!origin) return cb(null, true);

        const isLocalhost = env.NODE_ENV !== 'production' && /^https?:\/\/localhost(:\d+)?$/.test(origin);
        if (isLocalhost || frontendOrigins.has(origin)) {
          return cb(null, true);
        }

        // origin อื่นไม่ให้ผ่าน
        cb(null, false);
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
        // Health polling — don't rate-limit
        const pathname = req.url.split('?')[0];
        return pathname === '/health' || pathname === '/health/live' || pathname === '/health/ready';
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
      const options = rolloutOptions();
      await runStartupTasks(options, ensureDefaultAdmin, startCleanScreenshotCron);
      if (!options.startupTasks && process.env.ENABLE_SCREENSHOT_CLEANUP === 'true') {
        startCleanScreenshotCron();
      }
    });

    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`Server running at http://${env.HOST}:${env.PORT}`);

  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

start();
