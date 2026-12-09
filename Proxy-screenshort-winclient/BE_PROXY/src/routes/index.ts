import { createReadStream } from 'node:fs';
import windowsUpdates from "./windowsUpdates";
import oaSyncRoutes from './oaSync.route';
import oaDeleteRoutes from './oaDelete.route';
import readinessRoutes from './readiness.route';
import oaScreenshotsRoutes from './oaScreenshots.route';
import { FastifyInstance } from 'fastify';
import userRoutes from './user.route';
import authRoutes from './auth.route';
import websiteRoutes from './website.route';
import piholeRoutes from "./blackList.route";
import serversRoutes from './serverRoutes';
import groupRoutes from './group.route';
import userScreenRoutes from './userScreen.route';
import settingRoutes from './setting.route';

export default async function registerRoutes(app: FastifyInstance) {
    app.register(readinessRoutes);
    app.get('/download/mac', async (_, reply) => {
        reply.header('Cache-Control', 'no-store');
        reply.header('Content-Disposition', 'attachment; filename="OKProxy-1.0-macOS-arm64.dmg"');
        return reply.type('application/octet-stream').send(
            createReadStream(process.env.MAC_RELEASE_FILE || '/root/PKONE/Release/mac/mac-1.0.dmg')
        );
    });
    app.get("/", async (_req, reply) => {
        return reply.send({
            status: "ok",
            message: "service is running"
        });
    });
    app.register(oaSyncRoutes, { prefix: '/integrations/oa' });
    app.register(oaDeleteRoutes, { prefix: '/integrations/oa' });
    app.register(oaScreenshotsRoutes, { prefix: '/integrations/oa' });
    app.register(authRoutes, { prefix: '/auth' });
    app.register(userRoutes, { prefix: '/users' });
    app.register(websiteRoutes, { prefix: '/websites' });
    app.register(piholeRoutes, { prefix: "/blocklist" });
    app.register(serversRoutes, { prefix: "/server" });
    app.register(groupRoutes, { prefix: '/groups' });
    app.register(userScreenRoutes, { prefix: '/user' });
    app.register(windowsUpdates, { prefix: "/setting/windows" });
    app.register(settingRoutes, { prefix: '/setting' });
}
