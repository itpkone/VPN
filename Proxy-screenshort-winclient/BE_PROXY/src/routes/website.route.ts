import { FastifyInstance } from 'fastify';
import { WebsiteController } from '../controllers/website.controller';
import { authMiddleware, requireRole } from '../middlewares/auth';
import {
    CreateWebsiteInput,
    UpdateWebsiteInput,
} from '../contracts/website.contracts';

const controller = new WebsiteController();

export default async function websiteRoutes(app: FastifyInstance) {
    const pre = [authMiddleware];
    const devOnly = [authMiddleware, requireRole('dev')];

    app.get('/', { preHandler: pre }, controller.list.bind(controller));

    app.post<{ Body: CreateWebsiteInput }>('/', { preHandler: devOnly }, controller.create.bind(controller));

    app.patch<{ Params: { id: string }; Body: UpdateWebsiteInput }>('/:id', { preHandler: devOnly }, controller.update.bind(controller));

    app.delete<{ Params: { id: string } }>('/:id', { preHandler: devOnly }, controller.delete.bind(controller));
}
