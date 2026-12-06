import fp from "fastify-plugin";
import mongoose from "mongoose";
import { FastifyInstance } from "fastify";

interface MongoPluginOptions {
  uri: string;
}

export default fp<MongoPluginOptions>(async (fastify: FastifyInstance, opts) => {
  try {
    mongoose.set("strictQuery", true);

    await mongoose.connect(opts.uri);

    fastify.log.info("MongoDB connected");

    fastify.decorate("mongoose", mongoose);
  } catch (err) {
    fastify.log.error(err, "MongoDB connection failed");
    process.exit(1);
  }
});
