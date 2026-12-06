import axios from "axios";
import { BlocklistModel } from "../models/blocklist.model";
import { logger } from "../utils/logger";

const MAIN_SERVER = process.env.MAIN_SERVER;

/**
 * Fetch the canonical blocklist from BE_PROXY (MAIN_SERVER). Used on install
 * so a brand-new Xray node starts life with the same blocklist rules the rest
 * of the fleet already enforces — without this bootstrap, a freshly-installed
 * server would happily serve youtube.com until the admin remembers to press
 * "Update Blocklist to All Servers" manually.
 *
 * Falls back to an empty list on error — better to install a server with no
 * blocks than to fail the install because BE_PROXY was briefly unreachable.
 * The admin can always re-run the resync from the UI.
 */
export async function fetchBlocklist(): Promise<string[]> {
  if (!MAIN_SERVER) {
    logger.warn("MAIN_SERVER env not set — skipping blocklist bootstrap");
    return [];
  }

  try {
    const { data } = await axios.get(`${MAIN_SERVER}/blocklist/list`, {
      timeout: 8_000,
    });

    if (data?.status !== "success" || !Array.isArray(data?.data)) {
      logger.warn({ payload: data }, "Unexpected /blocklist/list shape");
      return [];
    }

    // Strip "domain:" prefix if present (Xray rule format → plain domain)
    return data.data
      .map((d: string) => (d.startsWith("domain:") ? d.slice(7) : d))
      .filter((d: string) => typeof d === "string" && d.length > 0);
  } catch (err: any) {
    logger.warn({ err: err?.message ?? String(err) }, "fetchBlocklist failed");
    return [];
  }
}

/**
 * One-shot bootstrap: pull blocklist from BE_PROXY and write it into this
 * server's local BlocklistModel so writeXrayConfig() picks it up. Call BEFORE
 * writeXrayConfig() during install — after, the caller restarts Xray and the
 * routing rules are live.
 *
 * Idempotent: uses $set so repeated calls converge on the master list.
 */
export async function seedBlocklistFromMaster(): Promise<number> {
  const domains = await fetchBlocklist();
  await BlocklistModel.findOneAndUpdate(
    {},
    { $set: { domains } },
    { upsert: true, new: true }
  );
  logger.info({ count: domains.length }, "Blocklist seeded from MAIN_SERVER");
  return domains.length;
}
