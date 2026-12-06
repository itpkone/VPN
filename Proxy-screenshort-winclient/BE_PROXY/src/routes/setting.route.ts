import { FastifyInstance } from "fastify";
import { getSettings, createSetting, updateSetting, deleteSetting } from "../controllers/setting.controller";
import { settingSchema, createSettingSchema, updateSettingSchema, deleteSettingSchema } from "../schemas/setting.schema";
import { authMiddleware, requireRole } from "../middlewares/auth";

export default async function settingRoutes(app: FastifyInstance) {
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
