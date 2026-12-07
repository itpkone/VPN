// Vite proxies /api to the local backend in development.
export const Endpoint =
    (import.meta.env.VITE_API_URL as string | undefined) ||
    (import.meta.env.DEV ? "/api" : "https://ok-proxy-v2-n.route-node.com");
