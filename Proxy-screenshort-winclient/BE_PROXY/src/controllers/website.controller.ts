import { FastifyReply, FastifyRequest } from 'fastify';
import { WebsiteRepository } from '../repositories/website.repository';
import { WebsiteService } from '../services/website.service';
import { GroupModel } from '../models/group.model';
import { UserModel } from '../models/user.model';
import {
    CreateWebsiteInput,
    UpdateWebsiteInput,
} from '../contracts/website.contracts';

const websiteRepo = new WebsiteRepository();
const websiteService = new WebsiteService(websiteRepo);

export class WebsiteController {
    async list(request: FastifyRequest, reply: FastifyReply) {
        try {
            // Show only the websites bound to the requester (dev / full-admin = all).
            const auth = request.authUser;
            const scopeIds = auth?.fullAccess ? undefined : (auth?.websites ?? []);
            const websites = await websiteRepo.findAll(scopeIds);
            reply.success(websites);
        } catch (err) {
            reply.error('Failed to get websites', 500, err);
        }
    }

    async create(request: FastifyRequest<{ Body: CreateWebsiteInput }>, reply: FastifyReply) {
        try {
            const website = await websiteService.createWebsite(request.body);
            reply.success(
                { id: website._id, name: website.name },
                'Website created',
                {},
                201
            );
        } catch (err) {
            reply.error('Failed to create website', 500, err);
        }
    }

    async update(request: FastifyRequest<{ Params: { id: string }; Body: UpdateWebsiteInput }>, reply: FastifyReply) {
        try {
            const { id } = request.params;
            const website = await websiteService.updateWebsite(id, request.body);

            if (!website) {
                return reply.error('Website not found', 404);
            }

            reply.success({ id: website._id, name: website.name }, 'Website updated');
        } catch (err) {
            reply.error('Failed to update website', 500, err);
        }
    }

    async delete(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
        try {
            const { id } = request.params;
            const existing = await websiteRepo.findById(id);

            if (!existing) {
                return reply.error('Website not found', 404);
            }

            const [group, user] = await Promise.all([
                GroupModel.exists({ websites: id }), UserModel.exists({ websites: id }),
            ]);
            if (group || user) return reply.error('Website is referenced by groups or users', 409);
            await websiteService.deleteWebsite(id);
            reply.success(null, 'Website deleted');
        } catch (err) {
            reply.error('Failed to delete website', 500, err);
        }
    }
}
