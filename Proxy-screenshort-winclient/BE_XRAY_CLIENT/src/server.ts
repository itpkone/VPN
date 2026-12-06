import "dotenv/config";
import { buildApp } from "./app";
import { syncUsersToXray } from "./services/xray.service";
import { validateConfig } from "./utils/runtime-config";

async function start() {
  validateConfig();

  const app = buildApp();

  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || "127.0.0.1";
  const url = `http://${host === "127.0.0.1" ? "localhost" : host}:${port}`;

  try {
    await app.listen({ port, host });

    console.log("Xray Agent running on:", url);
    console.log("Swagger DOC:", `${url}/docs`);

    // Rebuild Xray config from DB on startup (covers case where xray was restarted
    // externally and lost the in-memory inbound state — config file is source of truth).
    setTimeout(async () => {
      await syncUsersToXray();
      console.log("Startup sync complete");
    }, 3000);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
