import { FastifyInstance, FastifyRequest } from "fastify";
import { getScreens, getScreenByUsername, uploadScreens } from "../controllers/userScreen.controller";
import { getAllUserScreensSchema, getScreensByUserSchema, UploadUserScreenSchema } from "../schemas/userScreen.schema";
import { authMiddleware, requireRole } from "../middlewares/auth";

// Keep metadata queries separate from agents sharing the same public IP.
const screenRateLimit = (max: number) => ({
  max,
  timeWindow: '1 minute',
  hook: 'preHandler' as const,
  keyGenerator: (request: FastifyRequest) => request.authUser!.id,
});

export default async function userScreenRoutes(app: FastifyInstance) {
  // Upload — PUBLIC (agents use this)
  app.post('/upload/:username', { schema: UploadUserScreenSchema }, uploadScreens);

  // Screenshot viewing is limited to dev/manager/leader/oa/trainer, within website + rank scope.
  app.get('/getscreens', {
    config: { rateLimit: screenRateLimit(120) },
    schema: getAllUserScreensSchema,
    preHandler: [authMiddleware, requireRole('dev', 'manager', 'leader', 'oa', 'trainer')],
  }, getScreens);

  // Get screens by username — same backend roles
  app.get('/getscreenbyname/:username', {
    config: { rateLimit: screenRateLimit(120) },
    schema: getScreensByUserSchema,
    preHandler: [authMiddleware, requireRole('dev', 'manager', 'leader', 'oa', 'trainer')],
  }, getScreenByUsername);
}
