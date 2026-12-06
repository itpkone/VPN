import React, { useEffect, useState, useCallback } from "react";
import {
  Box, Button, Paper, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, IconButton, Pagination, Dialog,
  DialogTitle, DialogContent, DialogActions, TextField, Typography,
  Chip, CircularProgress, Card, CardContent, Alert, Tooltip
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import RefreshIcon from "@mui/icons-material/Refresh";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import Sidebar from "../components/Sidebar";
import { getServers } from "../service/server";
import {
  getXrayStatus, getXrayHealth, installXray, uninstallXray,
  getXrayUsers, addXrayUser, updateXrayUser, deleteXrayUser,
  type XrayUser
} from "../service/xray";
import { type Server } from "../types/types";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";

interface XrayStatusInfo {
  installed: boolean;
  version: string | null;
  serviceActive: boolean;
  apiReachable: boolean;
  tlsCert: boolean;
  configExists: boolean;
}

const ServerDetail: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  const [server, setServer] = useState<Server | null>(null);
  const [xrayStatus, setXrayStatus] = useState<XrayStatusInfo | null>(null);
  const [xrayRunning, setXrayRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState("");

  // Users
  const [users, setUsers] = useState<XrayUser[]>([]);
  const [userPage, setUserPage] = useState(1);
  const [userTotal, setUserTotal] = useState(0);
  const [userLimit] = useState(10);
  const [proxyHost, setProxyHost] = useState("");
  const [proxyPort, setProxyPort] = useState("8443");

  // Install form
  const [openInstall, setOpenInstall] = useState(false);
  const [installDomain, setInstallDomain] = useState("");
  const [installPort, setInstallPort] = useState(8443);

  // User form
  const [openUserForm, setOpenUserForm] = useState(false);
  const [editingUser, setEditingUser] = useState<XrayUser | null>(null);
  const [formUser, setFormUser] = useState("");

  const [sidebarOpen, setSidebarOpen] = useState(true);

  // Load server info from main backend
  useEffect(() => {
    (async () => {
      try {
        const res = await getServers();
        const svr = res.data.find((s: Server) => s._id === id);
        if (svr) setServer(svr);
        else setError("Server not found");
      } catch {
        setError("Failed to load server");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  const refreshStatus = useCallback(async () => {
    if (!server) return;
    try {
      const [status, health] = await Promise.all([
        getXrayStatus(server.url).catch(() => null),
        getXrayHealth(server.url).catch(() => null),
      ]);
      if (status) setXrayStatus(status);
      setXrayRunning(health?.xray === "running");
    } catch {
      setXrayStatus(null);
      setXrayRunning(false);
    }
  }, [server]);

  const fetchUsers = useCallback(async () => {
    if (!server || !xrayRunning) return;
    try {
      const res = await getXrayUsers(server.url, userPage, userLimit);
      setUsers(res.items);
      setUserTotal(res.total);
      if (res.serverHost) setProxyHost(res.serverHost);
      if (res.serverPort) setProxyPort(res.serverPort);
    } catch {
      setUsers([]);
    }
  }, [server, xrayRunning, userPage, userLimit]);

  useEffect(() => {
    if (server) refreshStatus();
  }, [server, refreshStatus]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const buildVlessUrl = (u: XrayUser): string => {
    if (u.url) return u.url;
    if (!proxyHost || !u.uuid) return "";
    const label = encodeURIComponent(u.user);
    return `vless://${u.uuid}@${proxyHost}:${proxyPort}?encryption=none&security=tls&type=tcp&sni=${proxyHost}#${label}`;
  };

  // Actions
  const handleInstall = async () => {
    if (!server) return;
    setActionLoading(true);
    try {
      await installXray(server.url, { domain: installDomain, port: installPort });
      setOpenInstall(false);
      await refreshStatus();
    } catch (err: any) {
      setError(err?.response?.data?.message || "Install failed");
    } finally {
      setActionLoading(false);
    }
  };

  const handleUninstall = async () => {
    if (!server) return;
    if (!confirm("Are you sure? This will remove Xray, config, and all users.")) return;
    setActionLoading(true);
    try {
      await uninstallXray(server.url);
      setUsers([]);
      setUserTotal(0);
      await refreshStatus();
    } catch (err: any) {
      setError(err?.response?.data?.message || "Uninstall failed");
    } finally {
      setActionLoading(false);
    }
  };

  // User CRUD
  const handleSaveUser = async () => {
    if (!server) return;
    try {
      if (editingUser) {
        await updateXrayUser(server.url, { user: formUser });
      } else {
        await addXrayUser(server.url, { user: formUser });
      }
      setOpenUserForm(false);
      setEditingUser(null);
      setFormUser("");
      fetchUsers();
    } catch (err: any) {
      setError(err?.response?.data?.message || "Failed to save user");
    }
  };

  const handleEditUser = (u: XrayUser) => {
    setEditingUser(u);
    setFormUser(u.user);
    setOpenUserForm(true);
  };

  const handleDeleteUser = async (username: string) => {
    if (!server) return;
    if (!confirm(`Delete user "${username}"?`)) return;
    try {
      await deleteXrayUser(server.url, username);
      fetchUsers();
    } catch (err: any) {
      setError(err?.response?.data?.message || "Failed to delete user");
    }
  };

  const copyVlessUrl = (u: XrayUser) => {
    const url = buildVlessUrl(u);
    if (!url) return;
    navigator.clipboard.writeText(url);
  };

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", height: "100vh" }}>
        <CircularProgress />
      </Box>
    );
  }

  if (!server) {
    return (
      <Box sx={{ p: 4 }}>
        <Alert severity="error">Server not found</Alert>
        <Button onClick={() => navigate("/servers")} sx={{ mt: 2 }}>
          Back to Servers
        </Button>
      </Box>
    );
  }

  return (
    <Box sx={{ display: "flex" }}>
      <Sidebar open={sidebarOpen} setOpen={setSidebarOpen} />
      <Box
        sx={{
          flexGrow: 1, minWidth: 0, overflow: "auto",
          p: 3,
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Header */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 3 }}>
          <IconButton onClick={() => navigate("/servers")}>
            <ArrowBackIcon />
          </IconButton>
          <Typography variant="h4">{server.name}</Typography>
          <Chip
            label={xrayRunning ? "Xray Running" : "Xray Stopped"}
            color={xrayRunning ? "success" : "error"}
            size="small"
          />
          <IconButton onClick={refreshStatus} color="primary">
            <RefreshIcon />
          </IconButton>
        </Box>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>
            {error}
          </Alert>
        )}

        {/* Server Info Cards */}
        <Box sx={{ display: "flex", gap: 2, mb: 3, flexWrap: "wrap" }}>
          <Card sx={{ minWidth: 200 }}>
            <CardContent>
              <Typography color="text.secondary" gutterBottom>API URL</Typography>
              <Typography variant="body2" sx={{ wordBreak: "break-all" }}>{server.url}</Typography>
            </CardContent>
          </Card>

          {xrayStatus && (
            <>
              <Card sx={{ minWidth: 160 }}>
                <CardContent>
                  <Typography color="text.secondary" gutterBottom>Installed</Typography>
                  <Chip
                    label={xrayStatus.installed ? "Yes" : "No"}
                    color={xrayStatus.installed ? "success" : "default"}
                    size="small"
                  />
                </CardContent>
              </Card>
              <Card sx={{ minWidth: 160 }}>
                <CardContent>
                  <Typography color="text.secondary" gutterBottom>Service</Typography>
                  <Chip
                    label={xrayStatus.serviceActive ? "Active" : "Inactive"}
                    color={xrayStatus.serviceActive ? "success" : "error"}
                    size="small"
                  />
                </CardContent>
              </Card>
              <Card sx={{ minWidth: 160 }}>
                <CardContent>
                  <Typography color="text.secondary" gutterBottom>TLS Cert</Typography>
                  <Chip
                    label={xrayStatus.tlsCert ? "Valid" : "Missing"}
                    color={xrayStatus.tlsCert ? "success" : "warning"}
                    size="small"
                  />
                </CardContent>
              </Card>
              {xrayStatus.version && (
                <Card sx={{ minWidth: 200 }}>
                  <CardContent>
                    <Typography color="text.secondary" gutterBottom>Version</Typography>
                    <Typography variant="body2">{xrayStatus.version}</Typography>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </Box>

        {/* Install / Uninstall Actions */}
        <Box sx={{ display: "flex", gap: 2, mb: 3 }}>
          {(!xrayStatus || !xrayStatus.installed) && (
            <Button
              variant="contained"
              color="success"
              startIcon={actionLoading ? <CircularProgress size={18} /> : <PlayArrowIcon />}
              onClick={() => setOpenInstall(true)}
              disabled={actionLoading}
            >
              Install Xray
            </Button>
          )}
          {xrayStatus?.installed && (
            <Button
              variant="contained"
              color="error"
              startIcon={actionLoading ? <CircularProgress size={18} /> : <StopIcon />}
              onClick={handleUninstall}
              disabled={actionLoading}
            >
              Uninstall Xray
            </Button>
          )}
        </Box>

        {/* Proxy Users Section */}
        {xrayRunning && (
          <>
            <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 2 }}>
              <Typography variant="h5">Proxy Users ({userTotal})</Typography>
              <Button
                variant="contained"
                size="small"
                startIcon={<AddIcon />}
                onClick={() => {
                  setEditingUser(null);
                  setFormUser("");
                  setOpenUserForm(true);
                }}
              >
                Add User
              </Button>
            </Box>

            <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto" }}>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Username</TableCell>
                    <TableCell>UUID</TableCell>
                    <TableCell>VLESS URL</TableCell>
                    <TableCell align="center">{t("common.actions")}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {users.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} align="center">
                        {t("common.noData")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    users.map((u) => {
                      const vlessUrl = buildVlessUrl(u);
                      return (
                        <TableRow key={u.user}>
                          <TableCell>{u.user}</TableCell>
                          <TableCell sx={{ fontFamily: "monospace", fontSize: "0.8rem" }}>{u.uuid}</TableCell>
                          <TableCell>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                              <Typography variant="body2" sx={{ fontFamily: "monospace", fontSize: "0.75rem", wordBreak: "break-all", maxWidth: 400 }}>
                                {vlessUrl}
                              </Typography>
                              <Tooltip title="Copy">
                                <IconButton size="small" onClick={() => copyVlessUrl(u)}>
                                  <ContentCopyIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </Box>
                          </TableCell>
                          <TableCell align="center">
                            <Tooltip title={t("common.edit")}>
                              <IconButton color="primary" onClick={() => handleEditUser(u)}>
                                <EditIcon />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title={t("common.delete")}>
                              <IconButton color="error" onClick={() => handleDeleteUser(u.user)}>
                                <DeleteIcon />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {userTotal > userLimit && (
              <Pagination
                count={Math.ceil(userTotal / userLimit)}
                page={userPage}
                onChange={(_, value) => setUserPage(value)}
                sx={{ mt: 2, alignSelf: "flex-end" }}
              />
            )}
          </>
        )}

        {/* INSTALL DIALOG */}
        <Dialog open={openInstall} onClose={() => setOpenInstall(false)} maxWidth="sm" fullWidth>
          <DialogTitle>Install Xray</DialogTitle>
          <DialogContent>
            <TextField
              label="Domain"
              placeholder="xray-api.route-node.com"
              fullWidth
              margin="normal"
              value={installDomain}
              onChange={(e) => setInstallDomain(e.target.value)}
              helperText="Domain for TLS certificate (must point to this server)"
            />
            <TextField
              label="Port"
              type="number"
              fullWidth
              margin="normal"
              value={installPort}
              onChange={(e) => setInstallPort(Number(e.target.value))}
              helperText="VLESS listen port (default: 8443)"
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpenInstall(false)}>{t("common.cancel")}</Button>
            <Button
              onClick={handleInstall}
              variant="contained"
              color="success"
              disabled={!installDomain || actionLoading}
              startIcon={actionLoading ? <CircularProgress size={18} /> : undefined}
            >
              Install
            </Button>
          </DialogActions>
        </Dialog>

        {/* USER FORM DIALOG */}
        <Dialog open={openUserForm} onClose={() => setOpenUserForm(false)} maxWidth="sm" fullWidth>
          <DialogTitle>{editingUser ? "Edit User" : "Add User"}</DialogTitle>
          <DialogContent>
            <TextField
              label="Username"
              fullWidth
              margin="normal"
              value={formUser}
              onChange={(e) => setFormUser(e.target.value)}
              disabled={!!editingUser}
              helperText="UUID will be auto-generated by the server"
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpenUserForm(false)}>{t("common.cancel")}</Button>
            <Button
              onClick={handleSaveUser}
              variant="contained"
              color="primary"
              disabled={!formUser}
            >
              {editingUser ? t("common.save") : t("common.create")}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Box>
  );
};

export default ServerDetail;
