export const healthSchema = {
  description: "Health check endpoint",
  tags: ["System"],
  response: {
    200: {
      type: "object",
      properties: {
        status: { type: "string", example: "ok" },
        xray: { type: "string", example: "running" },
        active_users: { type: ["number", "null"], example: 8 },
        active_connections: { type: ["number", "null"], example: 120 },
        cpu_pct: { type: ["number", "null"], example: 12 },
        ram_used_mb: { type: ["number", "null"], example: 1840 },
        ram_total_mb: { type: ["number", "null"], example: 4096 },
        ram_pct: { type: ["number", "null"], example: 45 },
        net_rx_bps: { type: ["number", "null"], example: 524288 },
        net_tx_bps: { type: ["number", "null"], example: 262144 },
      },
    },
  },
};
