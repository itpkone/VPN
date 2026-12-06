import { FastifyRequest, FastifyReply } from "fastify";
import { execSync } from "child_process";
import { getXrayStatus, installXray, uninstallXray } from "../services/installer.service";

type InstallBody = {
  domain: string;
  email?: string;
  port?: number;
};

/**
 * POST /install
 * - If Xray already installed & running → return status (wasAlreadyInstalled:true)
 * - If not → install Xray binary + TLS cert + kernel tuning + open port + start VLESS+TLS inbound
 */
export const install = async (
  req: FastifyRequest<{ Body: InstallBody }>,
  reply: FastifyReply
) => {
  try {
    const result = await installXray({
      domain: req.body.domain,
      email: req.body.email,
      port: req.body.port,
    });

    if (result.wasAlreadyInstalled) {
      return reply.send({
        message: "Xray already installed and running",
        ...result,
      });
    }

    return reply.code(201).send({
      message: "Xray installed successfully",
      ...result,
    });
  } catch (err: any) {
    // Soft-success: install steps completed but a post-step (e.g. systemctl restart race) threw.
    // If Xray is actually installed + active, return 200 with warning instead of 500.
    const st = getXrayStatus();
    let serviceActive = false;
    try {
      execSync("systemctl is-active --quiet xray", { stdio: "pipe" });
      serviceActive = true;
    } catch {}

    if (st.installed && serviceActive) {
      return reply.code(200).send({
        message: "Xray installed (with warning)",
        warning: err.message,
        ...st,
      });
    }

    return reply.code(500).send({
      message: "Installation failed",
      error: err.message,
    });
  }
};

/** GET /install/status — check current Xray state without side effects. */
export const status = async (
  _req: FastifyRequest,
  reply: FastifyReply
) => {
  reply.send(getXrayStatus());
};

/** DELETE /delete — stop + remove xray binary, config, systemd unit, all users. */
export const remove = async (
  _req: FastifyRequest,
  reply: FastifyReply
) => {
  try {
    await uninstallXray();
    reply.send({ message: "Xray uninstalled", ...getXrayStatus() });
  } catch (err: any) {
    reply.code(500).send({ message: "Uninstall failed", error: err.message });
  }
};
