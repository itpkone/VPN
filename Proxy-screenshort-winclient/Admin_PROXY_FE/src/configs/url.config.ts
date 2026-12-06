// Auto-switch: localhost for `vite dev`, production URL for `vite build` (deploy).
// Override either side via .env.local → VITE_API_URL=...
export const Endpoint =
    (import.meta.env.VITE_API_URL as string | undefined) ||
    (import.meta.env.DEV
        ? "http://localhost:3070"
        : "https://ok-proxy-v2-n.route-node.com");

// Xray client API key (shared across all Xray servers)
