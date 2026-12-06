import { FastifyRequest, FastifyReply } from "fastify";
import { v4 as uuidv4 } from "uuid";
import { xrayService } from "../services/xray.service";
import { UserModel } from "../models/user.model";
import { getServerPort, getServerHost } from "../utils/runtime-config";
import {
  REALITY_ENABLE,
  REALITY_PUBLIC_KEY,
  REALITY_SHORT_ID,
  REALITY_SNI,
  REALITY_FINGERPRINT,
  REALITY_FLOW,
} from "../utils/xray-paths";

export type UserBody = {
  user: string;
  uuid?: string;
};

export type UpdateUserBody = {
  user: string;
  uuid?: string;
};

type UserParam = { user: string };
type Query = { page?: number; limit?: number };

/**
 * Build VLESS share URL — consumed by Xray/sing-box clients (Win_client outbound).
 *   TLS:     vless://<uuid>@<host>:<port>?encryption=none&security=tls&type=tcp&sni=<host>#<label>
 *   REALITY: vless://<uuid>@<host>:<port>?encryption=none&security=reality&type=tcp
 *              &sni=<REALITY_SNI>&fp=<fp>&pbk=<pubkey>&sid=<shortid>&flow=<flow>#<label>
 * REALITY mode is per-node (env-driven); normal nodes keep emitting TLS URLs.
 */
function buildVlessUrl(uuid: string, host: string, port: string, label: string): string {
  if (REALITY_ENABLE) {
    const params = new URLSearchParams({
      encryption: "none",
      security: "reality",
      type: "tcp",
      sni: REALITY_SNI,
      fp: REALITY_FINGERPRINT,
      pbk: REALITY_PUBLIC_KEY,
      sid: REALITY_SHORT_ID,
      flow: REALITY_FLOW,
    });
    return `vless://${uuid}@${host}:${port}?${params.toString()}#${encodeURIComponent(label)}`;
  }
  const params = new URLSearchParams({
    encryption: "none",
    security: "tls",
    type: "tcp",
    sni: host,
  });
  return `vless://${uuid}@${host}:${port}?${params.toString()}#${encodeURIComponent(label)}`;
}

export const getUsers = async (
  req: FastifyRequest<{ Querystring: Query }>,
  reply: FastifyReply
) => {
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Number(req.query.limit) || 20, 100);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    UserModel.find({}, { _id: 0, user: 1, uuid: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    UserModel.countDocuments(),
  ]);

  const serverHost = getServerHost();
  const serverPort = getServerPort();

  reply.send({
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    items,
    serverIp: serverHost,
    serverHost,
    serverPort,
  });
};

export const addUser = async (
  req: FastifyRequest<{ Body: UserBody }>,
  reply: FastifyReply
) => {
  const uuid = req.body.uuid || uuidv4();
  await xrayService.add({ user: req.body.user, uuid });
  reply.code(201).send({ ok: true, user: req.body.user, uuid });
};

export const updateUser = async (
  req: FastifyRequest<{ Body: UpdateUserBody }>,
  reply: FastifyReply
) => {
  const uuid = req.body.uuid || uuidv4();
  await xrayService.update({ user: req.body.user, uuid });
  reply.send({ ok: true, user: req.body.user, uuid });
};

export const deleteUser = async (
  req: FastifyRequest<{ Params: UserParam }>,
  reply: FastifyReply
) => {
  await xrayService.remove(req.params.user);
  reply.send({ ok: true });
};

/**
 * POST /users/:user
 * Get-or-create user; if UUID supplied in body and differs, rotate it.
 * Returns VLESS share URL for client import.
 */
export const getUserByName = async (
  req: FastifyRequest<{ Params: UserParam; Body: UserBody }>,
  reply: FastifyReply
) => {
  const username = req.params.user;
  const suppliedUuid = req.body?.uuid;

  const existing = await UserModel.findOne(
    { user: username },
    { _id: 0, user: 1, uuid: 1 }
  ).lean();

  let userDoc: { user: string; uuid: string };

  if (!existing) {
    // Create + push to Xray via gRPC (zero-downtime)
    const uuid = suppliedUuid || uuidv4();
    await xrayService.add({ user: username, uuid });
    userDoc = { user: username, uuid };
  } else if (suppliedUuid && existing.uuid !== suppliedUuid) {
    // Rotate via gRPC (only this one client drops, others stay connected)
    await xrayService.update({ user: username, uuid: suppliedUuid });
    userDoc = { user: username, uuid: suppliedUuid };
  } else {
    userDoc = existing;
  }

  const serverHost = getServerHost();
  const port = getServerPort();

  if (!serverHost)
    return reply.code(500).send({
      message: "SERVER_DOMAIN or SERVER_IP not configured",
    });

  return reply.send({
    user: userDoc.user,
    uuid: userDoc.uuid,
    url: buildVlessUrl(userDoc.uuid, serverHost, port, userDoc.user),
  });
};
