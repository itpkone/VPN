import { FastifyInstance } from "fastify";
import * as ctrl from "../controllers/user.controller";
import { userBodySchema, getUsersSchema } from "../schema/user.schema";

export default async function (app: FastifyInstance) {
  app.get("/users", { schema: getUsersSchema }, ctrl.getUsers);

  app.post("/users", { schema: { body: userBodySchema } }, ctrl.addUser);

  app.put("/users", { schema: { body: userBodySchema } }, ctrl.updateUser);

  app.post(
    "/users/:user",
    { schema: { body: userBodySchema } },
    ctrl.getUserByName
  );

  app.delete("/users/:user", ctrl.deleteUser);
}
