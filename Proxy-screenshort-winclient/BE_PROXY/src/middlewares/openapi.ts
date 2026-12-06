import { FastifyReply, FastifyRequest } from 'fastify';

const expected = process.env.API_SECRET || "aZ3kP9mN2xQ7rT5uV8bC1dE4fG6hJ0kL3mN5pQ8sT2uV7wX9yZ1A4bC6dE0fG2hJ5kL8M3nP7qR9sT2u";

export async function openApiMiddleware(
    request: FastifyRequest,
    reply: FastifyReply
) {
    const provided = request.headers['x-api-secret'] as string;
    console.log("provided", provided);
    if (!provided || provided !== expected) {
        return reply.error(`You are not authorized to use this API`, 401);
    }
    return;
}

export default openApiMiddleware;