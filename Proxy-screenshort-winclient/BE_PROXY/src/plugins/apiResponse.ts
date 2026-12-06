import fp from 'fastify-plugin';
import type { FastifyInstance, FastifyReply } from 'fastify';

declare module 'fastify' {
    interface FastifyReply {
        success<T>(
            data?: T,
            message?: string,
            extra?: Record<string, unknown>,
            statusCode?: number
        ): void;
        error<E = unknown>(
            message?: string,
            statusCode?: number,
            errors?: E
        ): void;
    }
}

function clean(obj: Record<string, unknown>) {
    return Object.fromEntries(
        Object.entries(obj).filter(([, v]) => v !== undefined)
    );
}

export default fp(async function apiResponse(app: FastifyInstance) {
    app.decorateReply(
        'success',
        function <T>(
            this: FastifyReply,
            data?: T,
            message = 'Success',
            extra: Record<string, unknown> = {},
            statusCode = 200
        ) {
            const payload = {
                status: 'success' as const,
                message,
                ...clean({ data }),
                ...extra,
            };
            this.code(statusCode).send(payload);
        }
    );

    app.decorateReply(
        'error',
        function <E>(
            this: FastifyReply,
            message = 'Something went wrong',
            statusCode = 400,
            errors?: E
        ) {
            const payload = {
                status: 'error' as const,
                message,
                ...clean({ errors }),
            };
            this.code(statusCode).send(payload);
        }
    );
});
