import { FastifyReply, FastifyRequest } from "fastify";
import { UserScreen } from "../models/userScreen.model";
import { deleteScreenshot, screenshotFiles, uploadScreenshot } from "../utils/screenshotStorage";
import { toBangkokDate } from "../utils/time";
import { UserRepository } from "../repositories/user.repository";
import { docWithinScope, accountScopeFilter } from "../utils/scope";
import { UserModel } from "../models/user.model";
import { canSeeRole } from "../utils/rank";
import { protectedGroupKind } from "../utils/groupMembership";

async function screenMetadata(screen: any) {
  return {
    _id: screen._id, username: screen.username, createdAt: screen.createdAt,
    files: await screenshotFiles(screen.files, url => url),
  };
}

export const getScreens = async (request: FastifyRequest, reply: FastifyReply) => {
  const auth = request.authUser;
  // Defense-in-depth: only principals granted screen-recording access by auth middleware.
  if (!auth || !auth.canViewScreen) {
    return reply.status(403).send({ message: 'No permission to view screen recordings' });
  }
  const filter: Record<string, any> = {};
  if (auth && !auth.fullAccess) {
    // Scoped admin: only screens of users within its website scope.
    const scoped = await UserModel.find(accountScopeFilter(auth)).select('username');
    filter.username = { $in: scoped.map((u) => u.username) };
  }
  const screens = await UserScreen.find(filter).select('_id username createdAt files');
  return reply.header("Cache-Control", "private, no-store").send(await Promise.all(screens.map(screenMetadata)));
};

export const getScreenByUsername = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  try {
    const { username } = request.params as { username: string };

    const auth = request.authUser;
    if (!auth || !auth.canViewScreen) {
      return reply.status(403).send({ message: 'No permission to view screen recordings' });
    }
    if (auth && !auth.fullAccess) {
      const target = await new UserRepository().findByUsername(username);
      if (!target || !canSeeRole(auth.role, target.role) || !docWithinScope(auth, ((target as any).websites ?? []) as any[])) {
        return reply.status(403).send({ message: 'Outside your scope' });
      }
    }

    const {
      page = '1',
      limit = '20',
      startDate,
      endDate,
    } = request.query as {
      page?: string;
      limit?: string;
      startDate?: string;
      endDate?: string;
    };

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
    const skip = (pageNum - 1) * limitNum;

    const filter: Record<string, any> = { username };

    if (startDate && endDate) {
      const start = toBangkokDate(startDate, false);
      const end = toBangkokDate(endDate, true);

      if (start > end) {
        return reply.status(400).send({
          message: 'startDate must be before or equal to endDate',
        });
      }
      filter.createdAt = { $gte: start, $lte: end };
    }

    const [screens, total] = await Promise.all([
      UserScreen.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .select('-keys -__v -updatedAt')
        .lean(),
      UserScreen.countDocuments(filter),
    ]);

    if (screens.length === 0) {
      return reply.status(404).send({
        data: screens,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
          hasNext: skip + screens.length < total,
          hasPrev: pageNum > 1,
        },
      });
    }

    return reply.header("Cache-Control", "private, no-store").send({
      data: await Promise.all(screens.map(screenMetadata)),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
        hasNext: skip + screens.length < total,
        hasPrev: pageNum > 1,
      },
    });
  } catch (error) {
    request.log.error(error);
    return reply.status(500).send({ message: 'Get user screens failed' });
  }
};

export const uploadScreens = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  const keys: string[] = [];
  let stored = false;
  try {
    const { username } = request.params as { username: string };

    // Resolve group privacy before reading files. Lookup failures must not save captures.
    const user = await new UserRepository().findByUsernameWithGroupServer(username);
    const ownerId = user?._id;
    const groupKind = protectedGroupKind(user?.group_id as any);
    if (groupKind === 'manager' || groupKind === 'zy' || groupKind === 'cw') {
      return reply.send({ message: 'Screenshot skipped for this group', skipped: true, files: [] });
    }

    // Defensive: drop screenshots outside working hours.
    // Win_client already checks status via /users/check-user and stops the
    // screenshot service when outside the window, but a stale client or a
    // misbehaving custom client might keep uploading — reject on BE side.
    try {
      const { isWithinWorkingHours } = require('../utils/workingHours');
      if (user) {
        const enabled = !!user.status;
        const withinHours = isWithinWorkingHours(user, 5);
        if (!enabled || !withinHours) {
          return reply.status(403).send({
            message: 'Outside working hours — upload rejected',
            user_enabled: enabled,
            within_hours: withinHours,
          });
        }
      }
    } catch (e: any) {
      request.log.warn(e, 'Screen upload hours-check failed (allowing)');
    }

    if (!request.isMultipart()) {
      return reply.status(415).send({
        message: 'Request must be multipart/form-data',
      });
    }

    const parts = request.files();
    const files: any[] = [];

    for await (const part of parts) {
      if (!part.mimetype || !part.mimetype.startsWith('image/')) continue;

      const { file, key } = await uploadScreenshot(part, username);

      // Reuse the original as the thumbnail.
      files.push({ file, thumbnail: file });
      keys.push(key);
    }

    if (files.length === 0) {
      return reply.status(400).send({ message: 'No image file uploaded' });
    }

    const screen = new UserScreen({ username, ...(ownerId ? { userId: ownerId } : {}), files, keys });
    await screen.save();
    stored = true;

    return reply.send({
      message: 'User Screen Uploaded',
      screen: screen._id,
      files,
    });
  } catch (error) {
    if (!stored) {
      const cleanup = await Promise.allSettled(keys.map(deleteScreenshot));
      for (const result of cleanup) {
        if (result.status === "rejected") request.log.error(result.reason, "Partial screenshot cleanup failed");
      }
    }
    request.log.error(error);
    return reply.status(500).send({ message: 'Upload user screen failed' });
  }
};
