# Changelog

All notable changes to the OK-Proxy / OKVPN monorepo
(GitHub: `OK-VPN-Project/Proxy-screenshort-winclient`, branch `master`).

Format loosely follows [Keep a Changelog](https://keepachangelog.com/).
The repo is versioned by **Win_client** release tags (`vMAJOR.MINOR.PATCH`);
per-release detail for the client lives in [`Win_client/releases/`](Win_client/releases/).
Planned larger work is tracked in [`SCALING.md`](SCALING.md).

---

## [Unreleased]

### Added
- **Website Management** (Admin FE) — `/websites` CRUD page + sidebar menu
  (dev-only); `service/website.ts` gains create/update/delete.
- **Website-scoped access control (server-enforced).** Accounts carry a
  `websites[]` binding; `dev` and admins with no assigned websites get full
  access, admins with >=1 website are scoped to those.
  - Users, Groups, Screenshots, and the website list are all filtered to the
    requester's websites on the backend (not just hidden in the UI).
  - VPN users must be assigned >=1 website; `dev` accounts are forced to none.
  - Admin-account create/update/delete restricted to dev / full-admin.
  - `Group` model gains `websites[]`; group create/update accept `websiteIds`.
  - FE: user form requires >=1 website; admin form hides websites when role=dev;
    group form assigns websites; every website picker shows only bound websites.
- **Migration tool** — `BE_PROXY/src/scripts/backfillWebsites.ts` assigns a chosen
  website to pre-existing users/groups that have none (dry-run by default;
  `--apply` to write; only touches website-less docs). Run before scoped admins
  go live so legacy data stays visible.
- **Server management restricted to dev** — `serverRoutes` create/update/delete +
  install-token now require `dev` (were dev+admin); `GET /server` now requires auth
  (was public). FE: Server page/menu stays visible to admins (they see all servers)
  but add/edit/delete buttons are dev-only.
- **Scoped-admin admin delegation** — a scoped admin can now create / edit / delete
  admin accounts scoped to its OWN website(s). It cannot create a `dev` or a
  full-access admin (empty websites), nor assign websites outside its scope —
  privilege escalation is guarded on create/update/delete/bulk.

### Fixed
- **Win_client — screenshot keepalive no longer suppressed while idle.**
  `ScreenshotService.RunLoop` gated the *entire* capture — including the 5-minute
  forced keepalive — behind the idle check, so a client left idle > 5 min stopped
  uploading and looked offline to admins even though it was still running. The loop
  now also fires when a keepalive is due, so idle-but-active clients still send one
  frame every 5 minutes. Active-user behaviour is unchanged.
  → [`Win_client/MyProxyApp.Gui/Services/ScreenshotService.cs`](Win_client/MyProxyApp.Gui/Services/ScreenshotService.cs)

### Docs
- Added this `CHANGELOG.md` and [`SCALING.md`](SCALING.md) (1000-user / 50-node roadmap).

### Dev / infra (not shipped)
- Wired up a local test environment: BE_PROXY + Admin_PROXY_FE on `localhost`,
  pointed at the local MongoDB (`ok_proxy_local`). Server `.env` preserved in
  `BE_PROXY/.env.server.bak`. Win_client dev config (`appsettings.Development.json`)
  points at `http://localhost:3070`.

### Not changed
- No VPN / sing-box / xray data-plane changes. See [`SCALING.md`](SCALING.md) for why
  the data plane is intentionally left alone.

---

## [1.4.4] — 2026-06-18 (Win_client) · pushed to repo 2026-07-23

### Added
- **BE_PROXY**: dedicated admin-account model / repository / service + migration
  (`adminAccounts.migration.ts`); user, auth and user-screen controllers reworked.
- **Win_client**: custom `.exe` picker and Discord preset in the split-tunnel
  selector; stable rollout of the NetworkHealth monitor.

### Changed
- **Win_client**: target selection is now mandatory before Connect (empty selection
  no longer silently routes everything).
- **Admin_PROXY_FE**: UserManagement updates.

### Removed
- `OKVIP.png`.

Full client detail → [`Win_client/releases/v1.4.4.md`](Win_client/releases/v1.4.4.md)

---

## [1.4.3-alpha] — 2026-04-24 (Win_client, alpha — not general rollout)

### Added
- **Win_client**: `NetworkHealthMonitor` — detects real PC-side network loss
  (Wi-Fi flap, cable pull, sleep/wake), pauses the engine while the PC has no
  physical NIC, and resumes when the network returns. Tunable via the
  `NetHealth` block in `appsettings.json`.

Full detail → [`Win_client/releases/v1.4.3-alpha.md`](Win_client/releases/v1.4.3-alpha.md)

---

## [1.4.2] — (Win_client)

### Added
- **Win_client**: tunnel-side flap handling — MTU tuning, TCP keepalive,
  bootstrap DNS, and server re-fetch on failure.
