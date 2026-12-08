import { FastifyInstance } from "fastify";
import { getSettings, createSetting, updateSetting, deleteSetting } from "../controllers/setting.controller";
import { settingSchema, createSettingSchema, updateSettingSchema, deleteSettingSchema } from "../schemas/setting.schema";
import { authMiddleware, requireRole } from "../middlewares/auth";

import {
  getVpnCheckLimit, saveVpnCheckLimit, MIN_CHECKS_PER_MINUTE, MAX_CHECKS_PER_MINUTE,
} from '../services/vpnRateLimit.service';

export default async function settingRoutes(app: FastifyInstance) {
  const devOnly = [authMiddleware, requireRole('dev')];
  app.get('/vpn-rate-limit', { preHandler: devOnly }, async (_request, reply) => {
    return reply.success({ requestsPerMinute: getVpnCheckLimit(), release: process.env.RELEASE_ID ?? null });
  });
  app.patch<{ Body: { requestsPerMinute: number } }>('/vpn-rate-limit', {
    preHandler: devOnly,
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['requestsPerMinute'],
        properties: {
          requestsPerMinute: { type: 'integer', minimum: MIN_CHECKS_PER_MINUTE, maximum: MAX_CHECKS_PER_MINUTE },
        },
      },
    },
  }, async (request, reply) => {
    const requestsPerMinute = await saveVpnCheckLimit(request.body.requestsPerMinute);
    return reply.success({ requestsPerMinute });
  });

  // Get settings — PUBLIC (agents read interval)
  app.get('/getsetting', { schema: settingSchema }, getSettings);

  // Create — dev only
  app.post('/', {
    schema: createSettingSchema,
    preHandler: [authMiddleware, requireRole('dev')],
  }, createSetting);

  // Update — dev only
  app.patch('/:id', {
    schema: updateSettingSchema,
    preHandler: [authMiddleware, requireRole('dev')],
  }, updateSetting);

  // Delete — dev only
  app.delete('/:id', {
    schema: deleteSettingSchema,
    preHandler: [authMiddleware, requireRole('dev')],
  }, deleteSetting);
}
