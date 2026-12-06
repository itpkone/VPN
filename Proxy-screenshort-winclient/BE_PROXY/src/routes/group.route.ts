import { FastifyInstance } from 'fastify';
import { authMiddleware, requireRole } from '../middlewares/auth';
import { GroupController } from '../controllers/group.controller';
import { CreateGroupInput, UpdateGroupInput, AssignUsersGroupInput } from '../contracts/group.contracts';
import { UserRole } from '../models/user.model';

const controller = new GroupController();

export default async function groupRoutes(app: FastifyInstance) {
    // Read (list/get/unassigned) — all backend roles (trainer/oa read-only)
    const preRead = [ authMiddleware, requireRole('dev', 'oa', 'manager', 'leader', 'trainer', 'it-hardware') ];
    // Edit (rename, change hours, reassign users) — mutating roles only
    const preEdit = [ authMiddleware, requireRole('dev', 'oa', 'manager', 'leader', 'it-hardware') ];
    // Destructive / structural (create + delete) — dev only
    const preDev  = [ authMiddleware, requireRole('dev') ];

    app.get('/',                 { preHandler: preRead }, controller.list.bind(controller));
    app.get('/getlist',          { preHandler: preRead }, controller.list.bind(controller));
    app.get<{ Querystring: { role?: UserRole; site?: string } }>(
        '/unassigned-users',     { preHandler: preRead }, controller.unassignedUsers.bind(controller));
    app.get<{ Params: { id: string } }>(
        '/:id',                  { preHandler: preRead }, controller.get.bind(controller));

    app.post<{ Body: CreateGroupInput }>(
        '/',                     { preHandler: preDev  }, controller.create.bind(controller));
    app.delete<{ Params: { id: string } }>(
        '/:id',                  { preHandler: preDev  }, controller.delete.bind(controller));

    app.put<{ Params: { id: string }; Body: UpdateGroupInput }>(
        '/:id',                  { preHandler: preEdit }, controller.update.bind(controller));
    app.post<{ Body: AssignUsersGroupInput }>(
        '/assign-users',         { preHandler: preEdit }, controller.assignUsers.bind(controller));
}
