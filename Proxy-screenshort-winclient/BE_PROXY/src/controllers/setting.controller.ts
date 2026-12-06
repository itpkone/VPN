import { FastifyReply, FastifyRequest } from "fastify";
import { Setting } from "../models/setting.model";

export const getSettings = async (request: FastifyRequest, reply: FastifyReply) => {
  const settings = await Setting.find().select("_id interval");
  return reply.send(settings);
};

export const getSetting = async (request: FastifyRequest, reply: FastifyReply) => {
  const { id } = request.query as { id: string };
  const setting = await Setting.findById(id).select("_id interval");
  if (!setting) return reply.status(404).send({ message: "Setting not found" });
  return reply.send(setting);
};

export const createSetting = async (request: FastifyRequest, reply: FastifyReply) => {
  const { interval } = request.body as any;
  if (await Setting.exists({})) return reply.status(409).send({ message: "Setting already exists" });
  // Preserve existing rows, while the fixed ID prevents concurrent first creates.
  const setting = new Setting({ _id: "000000000000000000000001", interval });
  try {
    await setting.save();
  } catch (error: any) {
    if (error?.code === 11000) return reply.status(409).send({ message: "Setting already exists" });
    throw error;
  }
  return reply.send({ message: "Setting created", settingId: setting._id });
};

export const updateSetting = async (request: FastifyRequest, reply: FastifyReply) => {
  const { id } = request.params as { id: string };
  const { interval } = request.body as any;
  const setting = await Setting.findById(id);
  if (!setting) return reply.status(404).send({ message: "Setting not found" });

  setting.interval = interval ?? setting.interval;
  await setting.save();
  return reply.send({ message: "Setting updated" });
};

export const deleteSetting = async (request: FastifyRequest, reply: FastifyReply) => {
  const { id } = request.params as { id: string };
  const setting = await Setting.findById(id);
  if (!setting) return reply.status(404).send({ message: "Setting not found" });

  await setting.deleteOne();
  return reply.send({ message: "Setting deleted" });
};
