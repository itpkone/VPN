#!/usr/bin/env node
/**
 * Build xray-be.zip — cross-platform (Linux/Mac/Windows).
 *
 * The install script on the Xray VPS uses `unzip` (standard Ubuntu tool),
 * so the output MUST be a real zip, not a tar archive.
 *
 *   - Windows `tar -a -c -f out.zip ...` → native zip support (works)
 *   - Linux `tar -a -c -f out.zip ...`   → produces a TAR file with .zip ext (breaks)
 *
 * So we detect platform:
 *   - If `zip` CLI is available (Linux/Mac w/ InfoZIP) → use it
 *   - Else if on Windows → fall back to `tar -a`
 *   - Else → clear error
 */
const { execSync, spawnSync } = require("child_process");
const path = require("path");
const fs = require("fs");

const SRC_DIR = path.resolve(__dirname, "..");
const OUT_DIR = path.resolve(__dirname, "../../BE_PROXY/public");
const OUT = path.join(OUT_DIR, "xray-be.zip");

const files = ["dist", "package.json", "package-lock.json"];

function hasCmd(cmd) {
  const which = process.platform === "win32" ? "where" : "which";
  const r = spawnSync(which, [cmd], { stdio: "pipe" });
  return r.status === 0;
}

fs.mkdirSync(OUT_DIR, { recursive: true });

// Build to a temp file first so `zip` doesn't choke on a pre-existing
// non-zip file at the target (happens on Linux where an older broken
// build may have left a tar there).
const tmp = path.join(require("os").tmpdir(), `xray-be-${process.pid}.zip`);
try { fs.unlinkSync(tmp); } catch {}

if (hasCmd("zip")) {
  // InfoZIP — available on Linux/Mac by default
  console.log("Using `zip` CLI");
  execSync(`zip -r -q ${JSON.stringify(tmp)} ${files.map((f) => JSON.stringify(f)).join(" ")}`, {
    cwd: SRC_DIR,
    stdio: "inherit",
  });
} else if (process.platform === "win32") {
  // Windows tar has native zip support via -a flag
  console.log("Using Windows `tar -a`");
  execSync(`tar -a -c -f ${JSON.stringify(tmp)} ${files.join(" ")}`, {
    cwd: SRC_DIR,
    stdio: "inherit",
  });
} else {
  console.error(
    "ERROR: no `zip` command found. Install InfoZIP:\n" +
    "  Debian/Ubuntu:  sudo apt-get install zip\n" +
    "  macOS:          brew install zip  (usually preinstalled)\n" +
    "  Or run this script on Windows where tar supports zip natively."
  );
  process.exit(1);
}

// Move/copy tmp → OUT. Prefer rename; fall back to copy (cross-filesystem).
try {
  fs.renameSync(tmp, OUT);
} catch {
  fs.copyFileSync(tmp, OUT);
  fs.unlinkSync(tmp);
}

const size = fs.statSync(OUT).size;
console.log(`✅ ${path.relative(process.cwd(), OUT)} (${(size / 1024).toFixed(1)} KB)`);
