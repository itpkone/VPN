import { FastifyReply, FastifyRequest } from "fastify";
import { GroupRepository } from "../repositories/group.repository";
import { GroupService } from "../services/group.service";
import { CreateGroupInput, UpdateGroupInput, AssignUsersGroupInput } from "../contracts/group.contracts";
import { UserRepository } from "../repositories/user.repository";
import { UserService } from "../services/user.service";
import { group } from "console";
import { UserRole } from "../models/user.model";
import { docWithinScope, idsWithinScope, roleRankFilter, accountScopeFilter, accountWriteScopeFilter } from "../utils/scope";
import { canSeeRole, canEditTarget } from "../utils/rank";
import { GroupModel } from "../models/group.model";
import ServerModel from "../models/server.model";
import { Types, isValidObjectId } from "mongoose";
import { adminUserDto } from '../utils/adminUser';
import { canAddGroupMember, protectedGroupKind } from '../utils/groupMembership';

const groupRepo = new GroupRepository();
const groupService = new GroupService();

const userRepo = new UserRepository();
const userService = new UserService(userRepo);

function groupResponse(group: any, role?: string) {
    if (role !== 'it-hardware' || !group) return group;
    const value = typeof group.toObject === 'function' ? group.toObject() : group;
    return Object.fromEntries(['_id', 'name', 'start_time', 'end_time', 'websites', 'users']
        .filter(key => value[key] !== undefined).map(key => [key, value[key]]));
}

export class GroupController {
    async list(request: FastifyRequest, reply: FastifyReply) {
        try {
            const auth = request.authUser;
            const scopeWebsites = auth?.fullAccess ? undefined : (auth?.websites ?? []);
            const groups = await groupRepo.findAllWithUsers(scopeWebsites, roleRankFilter(auth));
            reply.success(groups.map(g => groupResponse(g, auth?.role)), 'Successfully get group list.');
        } catch (err) {
            reply.error('Failed to get groups', 500, err);
        }
    }

    async get(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
        try {
            const auth = request.authUser;
            const group = await groupRepo.findById(request.params.id, auth?.fullAccess ? undefined : (auth?.websites ?? []));
            if (!group) return reply.error('Group not found', 404);
            if (!docWithinScope(request.authUser, ((group as any).websites ?? []) as any[])) {
                return reply.error('Group is outside your scope', 403);
            }
            reply.success(groupResponse(group, auth?.role), 'Successfully get group');
        } catch (err) {
            reply.error('Failed to get group', 500, err);
        }
    }

    async create(request: FastifyRequest<{ Body: CreateGroupInput }>, reply: FastifyReply) {
        try {
            const { name, server } = request.body;

            if (!server) return reply.error("server is required", 400);

            const existing = await groupRepo.findByName(name);
            if (existing) return reply.error('Group name is already exist', 403);

            const group = await groupService.createGroup(request.body);

            // assign users to this group if userIds provided
            if (Array.isArray(request.body.userIds) && request.body.userIds.length > 0) {
                await userService.assignUsersToGroup(request.body.userIds, group);
            }

            return reply.success(group, 'Group created', {}, 201);
        } catch (err) {
            reply.error('Failed to create group', 500, err);
        }
    }

    async update(request: FastifyRequest<{ Params: { id: string }; Body: UpdateGroupInput }>, reply: FastifyReply) {
        try {
            const { id } = request.params;
            const auth = request.authUser;
            if (auth?.role === 'it-hardware' && Object.keys(request.body).some(key =>
                !['name', 'start_time', 'end_time', 'userIds'].includes(key))) {
                return reply.error('IT-HARDWARE can only change group names, hours and members', 403);
            }

            const existingGroup = await groupRepo.findById(id);
            if (!existingGroup) return reply.error('Group not found', 404);
            if (auth?.role === 'oa' && (!protectedGroupKind(existingGroup) || Object.keys(request.body).some(key => key !== 'userIds'))) {
                return reply.error('OA can only manage members of protected groups', 403);
            }
            if (Array.isArray(request.body.userIds) &&
                (!canAddGroupMember(auth?.role, existingGroup) || !canAddGroupMember(auth?.role, { name: request.body.name }))) {
                const members = await userRepo.findByIds(request.body.userIds);
                if (members.length !== new Set(request.body.userIds).size || members.some(u => String((u.group_id as any)?._id ?? u.group_id) !== id)) {
                    return reply.error('Your role cannot add members to this group', 403);
                }
            }
            if (!docWithinScope(auth, ((existingGroup as any).websites ?? []) as any[])) {
                return reply.error('Group is outside your scope', 403);
            }
            if (request.body.websiteIds !== undefined) {
                const oldSites = (existingGroup.websites ?? []).map(String);
                const newSites = (request.body.websiteIds ?? []).map(String);
                const changed = [...newSites.filter(id => !oldSites.includes(id)), ...oldSites.filter(id => !newSites.includes(id))];
                if ((!auth?.fullAccess && !newSites.length) || !idsWithinScope(auth, changed)) {
                    return reply.error('Cannot change websites outside your scope', 403);
                }
            }
            const structuralChange = ['server', 'start_time', 'end_time'].some(key =>
                (request.body as any)[key] !== undefined && String((request.body as any)[key] ?? '') !==
                String(key === 'server' ? (existingGroup.server as any)?._id ?? existingGroup.server : (existingGroup as any)[key] ?? ''));
            if (structuralChange && !idsWithinScope(auth, (existingGroup.websites ?? []).map(String))) {
                return reply.error('Changing routing or hours of a shared group requires all its websites', 403);
            }

            if (request.body.name) {
                const existing = await groupRepo.findByName(request.body.name);
                if (existing && existing._id.toString() !== id) {
                    return reply.error('Group name is already exist', 403);
                }
            }

            if (request.body.server !== undefined) {
                const serverId = request.body.server;
                if (!serverId || !isValidObjectId(serverId)) return reply.error('Valid server is required', 400);
                const previousId = String((existingGroup.server as any)?._id ?? existingGroup.server ?? '');
                if (serverId !== previousId) {
                    if (!auth?.fullAccess && !await GroupModel.exists({ server: new Types.ObjectId(serverId), websites: { $in: (auth?.websites ?? []).map(id => new Types.ObjectId(id)) } })) {
                        return reply.error('Server is outside your scope', 403);
                    }
                    if (!await ServerModel.exists({ _id: serverId })) return reply.error('Server not found', 404);
                }
            }

            if (auth && auth.role !== 'dev' && Array.isArray(request.body.userIds)) {
                const groupWebsites = (request.body.websiteIds ?? existingGroup.websites ?? []).map(String);
                const targets = await userRepo.findByIds(request.body.userIds);
                if (targets.length !== new Set(request.body.userIds).size || targets.some((u) =>
                    !docWithinScope(auth, u.websites ?? []) || !canEditTarget(auth.role, u.role) ||
                    (!auth.fullAccess && !(u.websites ?? []).some(site => groupWebsites.includes(String(site)))) ||
                    (!idsWithinScope(auth, (u.websites ?? []).map(String)) && String((u.group_id as any)?._id ?? u.group_id) !== id))) {
                    return reply.error('Users are outside your scope', 403);
                }
            }

            const group = await groupService.updateGroup(id, request.body);
            if (!group) return reply.error('Group not found', 404);

            // assign users to this group if userIds provided
            if (Array.isArray(request.body.userIds) && request.body.userIds.length > 0) {
                await userService.replaceUsersInGroup(group, request.body.userIds, accountWriteScopeFilter(auth));
            } else if (request.body.userIds !== undefined) {
                await userService.removeGroupUsers(group, accountWriteScopeFilter(auth));
            }

            reply.success(groupResponse(group, auth?.role), 'Group updated');
        } catch (err) {
            reply.error('Failed to update group', 500, err);
        }
    }

    async delete(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
        try {
            const { id } = request.params;
            const existing = await groupRepo.findById(id);
            if (!existing) return reply.error('Group not found', 401);

            const assignedCount = await userService.checkAssignedUsers(existing._id.toString());

            if (assignedCount > 0) {
            return reply.error(`Cannot delete group: ${assignedCount} user(s) assigned`, 409);
            }

            await groupService.deleteGroup(id);
            reply.success(null, 'Group deleted');
        } catch (err) {
            reply.error('Failed to delete group', 500, err);
        }
    }

    async assignUsers(request: FastifyRequest<{ Body: AssignUsersGroupInput }>, reply: FastifyReply) {
        try {
            const { userIds, groupId } = request.body;
            const auth = request.authUser;

            if (!Array.isArray(userIds) || userIds.length === 0) {
                return reply.error('userIds is required', 400);
            }

            let group = null;
            if (groupId !== null) {
                group = await groupRepo.findById(groupId);
                if (!group) return reply.error('Group not founr', 404);
                if (!docWithinScope(auth, ((group as any).websites ?? []) as any[])) {
                    return reply.error('Group is outside your scope', 403);
                }
            }
            if (auth?.role === 'oa' && !protectedGroupKind(group)) return reply.error('OA can only manage members of protected groups', 403);
            if (group && !canAddGroupMember(auth?.role, group)) {
                const members = await userRepo.findByIds(userIds);
                if (members.length !== new Set(userIds).size || members.some(u => String((u.group_id as any)?._id ?? u.group_id) !== groupId)) {
                    return reply.error('Your role cannot add members to this group', 403);
                }
            }
            // A scoped admin can only move its own (in-scope) users.
            if (auth && auth.role !== 'dev') {
                const targets = await userRepo.findByIds(userIds);
                if (targets.length !== new Set(userIds).size || targets.some((u) => !docWithinScope(auth, u.websites ?? []) || !idsWithinScope(auth, (u.websites ?? []).map(String)) || !canEditTarget(auth.role, u.role) || (!auth.fullAccess && group && !(group.websites ?? []).some(w => (u.websites ?? []).map(String).includes(String(w)))))) {
                    return reply.error('A user is outside your scope', 403);
                }
            }

            const result = await userService.assignUsersToGroup(userIds, group, accountWriteScopeFilter(auth));
            reply.success(
                { matched: result.matchedCount, modified: result.modifiedCount },
                'Users group updated'
            );
        } catch (err) {
            reply.error('Failed to assign users to group', 500, err);
        }
    }

    async unassignedUsers(request: FastifyRequest<{ Querystring: { role?: UserRole; site?: string } }>, reply: FastifyReply) {
        try {
            const { role = 'user', site } = request.query;
            const auth = request.authUser;
            if (!auth || !canSeeRole(auth.role, role)) return reply.success([], 'Successfully get unassigned users.');
            const scopeWebsites = auth.fullAccess ? undefined : auth.websites;
            const users = await userRepo.findUnassignedUsers(role, site, scopeWebsites);
            reply.success(users.map(user => adminUserDto(user, auth)), 'Successfully get unassigned users.');
        } catch (err) {
            reply.error('Failed to get unassigned users', 500, err);
        }
    }
}
