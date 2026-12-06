import React, { useEffect, useState, useCallback } from "react";
import {
  Box,
  Typography,
  Grid,
  Paper,
  Chip,
  IconButton,
  Tooltip,
  CircularProgress,
} from "@mui/material";
import StorageIcon from "@mui/icons-material/Storage";
import DnsIcon from "@mui/icons-material/Dns";
import RefreshIcon from "@mui/icons-material/Refresh";
import FiberManualRecordIcon from "@mui/icons-material/FiberManualRecord";
import PeopleAltIcon from "@mui/icons-material/PeopleAlt";
import MemoryIcon from "@mui/icons-material/Memory";
import DeveloperBoardIcon from "@mui/icons-material/DeveloperBoard";
import SwapVertIcon from "@mui/icons-material/SwapVert";
import GroupIcon from "@mui/icons-material/Group";
import CloudDoneIcon from "@mui/icons-material/CloudDone";
import VerifiedUserIcon from "@mui/icons-material/VerifiedUser";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import Sidebar from "../components/Sidebar";
import { getDashboardServers, type DashboardServer } from "../service/server";
import { getUserStats, type UserStats } from "../service/user";
import { useTranslation } from "react-i18next";

type ServerStatus = "online" | "offline" | "loading";

/** Format bytes/sec → human "1.2 MB/s" / "650 KB/s" / "—" */
function fmtBps(b: number | null | undefined): string {
  if (b == null) return "—";
  if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + " MB/s";
  if (b >= 1024) return (b / 1024).toFixed(0) + " KB/s";
  return b + " B/s";
}

/** Format MB → "3.3 GB" / "452 MB" */
function fmtMb(mb: number | null | undefined): string {
  if (mb == null) return "—";
  if (mb >= 1024) return (mb / 1024).toFixed(1) + " GB";
  return mb + " MB";
}

const statusMeta: Record<
  ServerStatus,
  { label: string; color: "success" | "error" | "default" }
> = {
  online: { label: "Online", color: "success" },
  offline: { label: "Offline", color: "error" },
  loading: { label: "Checking…", color: "default" },
};

const Dashboard: React.FC = () => {
  const { t } = useTranslation();
  const isDev = localStorage.getItem("role") === "dev";
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [servers, setServers] = useState<DashboardServer[]>([]);
  const [statuses, setStatuses] = useState<Record<string, ServerStatus>>({});
  const [activeUsers, setActiveUsers] = useState<Record<string, number | null>>({});
  const [stats, setStats] = useState<
    Record<
      string,
      {
        cpu: number | null;
        ramUsedMb: number | null;
        ramTotalMb: number | null;
        ramPct: number | null;
        rxBps: number | null;
        txBps: number | null;
        certDays: number | null;
      }
    >
  >({});
  const [userStats, setUserStats] = useState<UserStats | null>(null);
  const [loadingList, setLoadingList] = useState(true);

  const checkServerStatus = useCallback((server: DashboardServer) => {
    if (!server.health) {
      setStatuses((prev) => ({ ...prev, [server._id]: "offline" }));
      setActiveUsers((prev) => ({ ...prev, [server._id]: null }));
      return;
    }
    setStatuses((prev) => ({ ...prev, [server._id]: "loading" }));
    try {
      const health = server.health;
      setStatuses((prev) => ({
        ...prev,
        [server._id]: health.xray === "running" ? "online" : "offline",
      }));
      // Xray reports unique client IPs, not authenticated account counts.
      const au =
        typeof health.active_users === "number" &&
        Number.isFinite(health.active_users) && health.active_users >= 0
          ? health.active_users
          : null;
      setActiveUsers((prev) => ({ ...prev, [server._id]: au }));
      setStats((prev) => ({
        ...prev,
        [server._id]: {
          cpu: typeof health.cpu_pct === "number" ? health.cpu_pct : null,
          ramUsedMb:
            typeof health.ram_used_mb === "number" ? health.ram_used_mb : null,
          ramTotalMb:
            typeof health.ram_total_mb === "number"
              ? health.ram_total_mb
              : null,
          ramPct: typeof health.ram_pct === "number" ? health.ram_pct : null,
          rxBps: typeof health.net_rx_bps === "number" ? health.net_rx_bps : null,
          txBps: typeof health.net_tx_bps === "number" ? health.net_tx_bps : null,
          certDays:
            typeof health.details?.tls_cert_expires_in_days === "number"
              ? health.details.tls_cert_expires_in_days
              : null,
        },
      }));
    } catch {
      setStatuses((prev) => ({ ...prev, [server._id]: "offline" }));
      setActiveUsers((prev) => ({ ...prev, [server._id]: null }));
      setStats((prev) => ({
        ...prev,
        [server._id]: {
          cpu: null,
          ramUsedMb: null,
          ramTotalMb: null,
          ramPct: null,
          rxBps: null,
          txBps: null,
          certDays: null,
        },
      }));
    }
  }, []);

  const fetchServers = useCallback(async (background = false) => {
    if (!background) setLoadingList(true);
    try {
      const list = await getDashboardServers();
      setServers(list);
      list.forEach((s) => checkServerStatus(s));
    } catch (err) {
      setActiveUsers({});
      console.error("Failed to load servers", err);
    } finally {
      setLoadingList(false);
    }
    // user totals come from BE_PROXY's mongo, not the xray servers
    try {
      const us = await getUserStats();
      setUserStats(us);
    } catch (err) {
      console.error("Failed to load user stats", err);
    }
  }, [checkServerStatus]);

  useEffect(() => {
    void fetchServers();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchServers(true);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [fetchServers]);

  const onlineCount = Object.values(statuses).filter(
    (s) => s === "online"
  ).length;
  const offlineCount = Object.values(statuses).filter(
    (s) => s === "offline"
  ).length;

  // Sum live Xray counts only for the servers this account can see.
  const totalActiveUsers = loadingList ? null : servers.reduce<number | null>(
    (total, server) => {
      const count = activeUsers[server._id];
      return total == null || count == null ? null : total + count;
    },
    0
  );
  // Aggregate bandwidth (sum across online servers).
  const totalRxBps = Object.values(stats).reduce<number>(
    (acc, s) => acc + (typeof s.rxBps === "number" ? s.rxBps : 0),
    0
  );
  const totalTxBps = Object.values(stats).reduce<number>(
    (acc, s) => acc + (typeof s.txBps === "number" ? s.txBps : 0),
    0
  );
  // Registered users from BE_PROXY mongo (role=user).
  const registeredUsers = userStats?.byRole?.user ?? null;

  return (
    <Box sx={{ display: "flex" }}>
      <Sidebar open={sidebarOpen} setOpen={setSidebarOpen} />

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          p: { xs: 2, md: 3 },
          transition: "margin 0.3s",
        }}
      >
        {/* Header */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            mb: 3,
            flexWrap: "wrap",
            gap: 1,
          }}
        >
          <Box>
            <Typography variant="h4" sx={{ fontWeight: 700 }}>
              {t("dashboard.title", "Dashboard")}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t("dashboard.subtitle", "Server status at a glance")}
            </Typography>
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
            <Chip
              size="small"
              color="success"
              variant="outlined"
              icon={<FiberManualRecordIcon sx={{ fontSize: 12 }} />}
              label={`${t("dashboard.serverOnline", "Server online")}: ${onlineCount}`}
            />
            <Chip
              size="small"
              color="error"
              variant="outlined"
              icon={<FiberManualRecordIcon sx={{ fontSize: 12 }} />}
              label={`${t("dashboard.serverOffline", "Server offline")}: ${offlineCount}`}
            />
            <Tooltip title={t("common.refresh", "Refresh")}>
              <IconButton onClick={() => void fetchServers()} size="small">
                <RefreshIcon />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>

        {/* Summary card — totals across all servers */}
        <Paper
          elevation={0}
          sx={{
            p: { xs: 2, md: 2.5 },
            mb: 3,
            border: "1px solid",
            borderColor: "divider",
            borderRadius: 0.75,
            display: "grid",
            gridTemplateColumns: { xs: "1fr 1fr", sm: isDev ? "repeat(4, 1fr)" : "repeat(3, 1fr)" },
            gap: { xs: 2, md: 3 },
          }}
        >
          {/* Registered users (BE_PROXY mongo) */}
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: 0.75,
                bgcolor: "primary.main",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <GroupIcon />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: "block", lineHeight: 1.1 }}
              >
                {t("dashboard.totalUsers", "Total users")}
              </Typography>
              <Typography
                sx={{ fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}
              >
                {registeredUsers ?? "—"}
              </Typography>
            </Box>
          </Box>

          {/* Online users (sum Xray active_users on visible servers) */}
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: 0.75,
                bgcolor: "success.main",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <PeopleAltIcon />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: "block", lineHeight: 1.1 }}
              >
                {t("dashboard.onlineUsers", "Online users")}
              </Typography>
              <Typography
                sx={{ fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}
              >
                {totalActiveUsers ?? "—"}
              </Typography>
            </Box>
          </Box>

          {/* Servers up / total */}
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: 0.75,
                bgcolor: offlineCount === 0 ? "success.main" : "warning.main",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <CloudDoneIcon />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: "block", lineHeight: 1.1 }}
              >
                {t("dashboard.serversUp", "Servers up")}
              </Typography>
              <Typography
                sx={{ fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}
              >
                {onlineCount}/{servers.length}
              </Typography>
            </Box>
          </Box>

          {/* Total bandwidth */}
          {isDev && <>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: 0.75,
                bgcolor: "info.main",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <SwapVertIcon />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: "block", lineHeight: 1.1 }}
              >
                {t("dashboard.totalBandwidth", "Bandwidth ↓/↑")}
              </Typography>
              <Typography
                sx={{
                  fontSize: 16,
                  fontWeight: 800,
                  lineHeight: 1.1,
                  fontFamily: "monospace",
                }}
              >
                {fmtBps(totalRxBps)} / {fmtBps(totalTxBps)}
              </Typography>
            </Box>
          </Box>
          </>}
        </Paper>

        {/* Server section */}
        <Typography
          variant="h6"
          sx={{ fontWeight: 600, mb: 2, display: "flex", alignItems: "center", gap: 1 }}
        >
          <StorageIcon fontSize="small" />
          {t("dashboard.servers", "Servers")}
        </Typography>

        {loadingList && servers.length === 0 ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
            <CircularProgress />
          </Box>
        ) : servers.length === 0 ? (
          <Paper sx={{ p: 4, textAlign: "center" }}>
            <Typography color="text.secondary">
              {t("dashboard.noServers", "No servers configured yet.")}
            </Typography>
          </Paper>
        ) : (
          <Grid container spacing={2}>
            {servers.map((s) => {
              const status: ServerStatus = statuses[s._id] || "loading";
              const meta = statusMeta[status];
              return (
                <Grid size={{ xs: 12, sm: 6, md: 4, lg: 3 }} key={s._id}>
                  <Paper
                    elevation={0}
                    sx={{
                      border: "1px solid",
                      borderColor: "divider",
                      borderRadius: 0.75,
                      overflow: "hidden",
                    }}
                  >
                    {/* Top bar: server name + cert expiry warn + LED */}
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        px: 1.5,
                        py: 1,
                        bgcolor: "action.hover",
                        borderBottom: "1px solid",
                        borderColor: "divider",
                        gap: 1,
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{
                          fontFamily: "monospace",
                          fontWeight: 700,
                          letterSpacing: 0.5,
                          color: "text.secondary",
                        }}
                      >
                        {s.name.toUpperCase()}
                      </Typography>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                        {(() => {
                          const days = stats[s._id]?.certDays;
                          if (typeof days !== "number") return null;
                          // Hide when cert is comfortably valid; warn otherwise.
                          if (days > 30) {
                            return (
                              <Tooltip title={`TLS cert OK — ${days} days left`}>
                                <VerifiedUserIcon
                                  sx={{ fontSize: 14, color: "success.main", opacity: 0.7 }}
                                />
                              </Tooltip>
                            );
                          }
                          const isCritical = days <= 7;
                          return (
                            <Tooltip
                              title={
                                isCritical
                                  ? `TLS cert expires in ${days} day(s) — renew NOW`
                                  : `TLS cert expires in ${days} days`
                              }
                            >
                              <Chip
                                size="small"
                                color={isCritical ? "error" : "warning"}
                                icon={<WarningAmberIcon sx={{ fontSize: 14 }} />}
                                label={`Cert ${days}d`}
                                sx={{ height: 20, fontSize: 10, fontWeight: 700 }}
                              />
                            </Tooltip>
                          );
                        })()}
                        <FiberManualRecordIcon
                          sx={{
                            fontSize: 12,
                            color:
                              status === "online"
                                ? "success.main"
                                : status === "offline"
                                ? "error.main"
                                : "text.disabled",
                            filter:
                              status === "online"
                                ? "drop-shadow(0 0 4px rgba(46,160,67,0.9))"
                                : "none",
                          }}
                        />
                      </Box>
                    </Box>

                    {/* Server body: icon + chip */}
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: 2,
                        p: 2,
                      }}
                    >
                      <Box
                        sx={{
                          width: 48,
                          height: 48,
                          borderRadius: 0.75,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          bgcolor:
                            status === "online"
                              ? "success.main"
                              : status === "offline"
                              ? "error.main"
                              : "action.selected",
                          color:
                            status === "online" || status === "offline"
                              ? "#fff"
                              : "text.secondary",
                        }}
                      >
                        <DnsIcon />
                      </Box>
                      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                        <Typography
                          variant="subtitle1"
                          sx={{
                            fontWeight: 600,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {s.name}
                        </Typography>
                        <Chip
                          size="small"
                          color={meta.color}
                          label={meta.label}
                          variant={status === "loading" ? "outlined" : "filled"}
                          sx={{ mt: 0.5, height: 20, fontSize: 11 }}
                        />
                      </Box>

                      {/* Active users — moved into the body, right side */}
                      <Tooltip
                        title={t("dashboard.activeUsers", "Active users")}
                        placement="top"
                      >
                        <Box
                          sx={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            minWidth: 60,
                            px: 1,
                            py: 0.5,
                            borderRadius: 0.75,
                            border: "1px solid",
                            borderColor:
                              status === "online" ? "success.main" : "divider",
                            color:
                              status === "online" ? "#fff" : "text.disabled",
                            bgcolor:
                              status === "online"
                                ? "success.main"
                                : "transparent",
                          }}
                        >
                          <PeopleAltIcon sx={{ fontSize: 18, opacity: 1 }} />
                          <Typography
                            sx={{
                              fontWeight: 800,
                              fontFamily: "monospace",
                              fontSize: 18,
                              lineHeight: 1.1,
                              letterSpacing: 0.5,
                            }}
                          >
                            {status !== "online" || activeUsers[s._id] == null
                              ? "—"
                              : activeUsers[s._id]}
                          </Typography>
                        </Box>
                      </Tooltip>
                    </Box>

                    {/* Footer: CPU / RAM / Network — system stats */}
                    {isDev && <>
                    <Box
                      sx={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr 1fr",
                        gap: 0,
                        borderTop: "1px solid",
                        borderColor: "divider",
                        bgcolor: "action.hover",
                      }}
                    >
                      {/* CPU */}
                      <Tooltip title="CPU" placement="top">
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 0.5,
                            px: 1,
                            py: 0.75,
                            borderRight: "1px solid",
                            borderColor: "divider",
                            color: "text.secondary",
                          }}
                        >
                          <DeveloperBoardIcon sx={{ fontSize: 14 }} />
                          <Typography
                            variant="caption"
                            sx={{ fontFamily: "monospace", fontWeight: 700 }}
                          >
                            {status === "online" && stats[s._id]?.cpu != null
                              ? `${stats[s._id].cpu}%`
                              : "—"}
                          </Typography>
                        </Box>
                      </Tooltip>

                      {/* RAM */}
                      <Tooltip
                        title={
                          status === "online" && stats[s._id]?.ramUsedMb != null
                            ? `RAM ${fmtMb(stats[s._id].ramUsedMb)} / ${fmtMb(
                                stats[s._id].ramTotalMb
                              )} (${stats[s._id].ramPct}%)`
                            : "RAM"
                        }
                        placement="top"
                      >
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 0.5,
                            px: 1,
                            py: 0.75,
                            borderRight: "1px solid",
                            borderColor: "divider",
                            color: "text.secondary",
                          }}
                        >
                          <MemoryIcon sx={{ fontSize: 14 }} />
                          <Typography
                            variant="caption"
                            sx={{ fontFamily: "monospace", fontWeight: 700 }}
                          >
                            {status === "online" && stats[s._id]?.ramPct != null
                              ? `${stats[s._id].ramPct}%`
                              : "—"}
                          </Typography>
                        </Box>
                      </Tooltip>

                      {/* Network in/out */}
                      <Tooltip
                        title={
                          status === "online" && stats[s._id]?.rxBps != null
                            ? `↓ ${fmtBps(stats[s._id].rxBps)}  ↑ ${fmtBps(
                                stats[s._id].txBps
                              )}`
                            : "Network"
                        }
                        placement="top"
                      >
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 0.5,
                            px: 1,
                            py: 0.75,
                            color: "text.secondary",
                          }}
                        >
                          <SwapVertIcon sx={{ fontSize: 14 }} />
                          <Typography
                            variant="caption"
                            sx={{
                              fontFamily: "monospace",
                              fontWeight: 700,
                              fontSize: 10,
                            }}
                          >
                            {status === "online" && stats[s._id]?.rxBps != null
                              ? `${fmtBps(stats[s._id].rxBps)}`
                              : "—"}
                          </Typography>
                        </Box>
                      </Tooltip>
                    </Box>
                    </>}
                  </Paper>
                </Grid>
              );
            })}
          </Grid>
        )}
      </Box>
    </Box>
  );
};

export default Dashboard;
