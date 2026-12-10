import React, { useEffect, useState, useCallback } from "react";
import {
  Box, Button, Paper, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, IconButton, Pagination, Dialog,
  DialogTitle, DialogContent, DialogActions, TextField, Typography,
  Chip, CircularProgress, Tooltip, Alert
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import StorageTwoToneIcon from "@mui/icons-material/StorageTwoTone";
import SettingsIcon from "@mui/icons-material/Settings";
import RefreshIcon from "@mui/icons-material/Refresh";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import TerminalIcon from "@mui/icons-material/Terminal";
import Sidebar from "../components/Sidebar";
import { getServers, addServer, updateServer, deleteServer, getInstallScript, rotateInstallToken } from "../service/server";
import VpnKeyIcon from "@mui/icons-material/VpnKey";
import { getXrayHealth } from "../service/xray";
import { type Server } from "../types/types";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

type ServerStatus = "online" | "offline" | "loading";

const ServerManagement: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [servers, setServers] = useState<Server[]>([]);
  const [statuses, setStatuses] = useState<Record<string, ServerStatus>>({});
  const [page, setPage] = useState(1);
  const [rowsPerPage] = useState(10);

  const [openCreate, setOpenCreate] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);
  const [openScript, setOpenScript] = useState(false);

  const [currentServer, setCurrentServer] = useState<Server | null>(null);
  const [formName, setFormName] = useState("");
  const [formUrl, setFormUrl] = useState("");
  const [formDomain, setFormDomain] = useState("");
  const [formIp, setFormIp] = useState("");
  const [formPort, setFormPort] = useState(8443);
  const [formMongoUser, setFormMongoUser] = useState("");
  const [formMongoPass, setFormMongoPass] = useState("");

  const [scriptContent, setScriptContent] = useState("");
  const [scriptLoading, setScriptLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(true);

  const role = localStorage.getItem("role");

  const fetchServers = async () => {
    try {
      const res = await getServers();
      setServers(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  const checkServerStatus = useCallback(async (server: Server) => {
    if (!server.url) {
      setStatuses((prev) => ({ ...prev, [server._id]: "offline" }));
      return;
    }
    setStatuses((prev) => ({ ...prev, [server._id]: "loading" }));
    try {
      const health = await getXrayHealth(server.url);
      setStatuses((prev) => ({
        ...prev,
        [server._id]: health.xray === "running" ? "online" : "offline",
      }));
    } catch {
      setStatuses((prev) => ({ ...prev, [server._id]: "offline" }));
    }
  }, []);

  const checkAllStatuses = useCallback(
    (serverList: Server[]) => {
      serverList.forEach((s) => checkServerStatus(s));
    },
    [checkServerStatus]
  );

  useEffect(() => {
    fetchServers();
  }, []);

  useEffect(() => {
    if (servers.length > 0) checkAllStatuses(servers);
  }, [servers, checkAllStatuses]);

  const start = (page - 1) * rowsPerPage;
  const end = start + rowsPerPage;
  const paginatedServers = servers.slice(start, end);

  const resetForm = () => {
    setFormName("");
    setFormUrl("");
    setFormDomain("");
    setFormIp("");
    setFormPort(8443);
    setFormMongoUser("");
    setFormMongoPass("");
  };

  const handleCreate = async () => {
    try {
      const res = await addServer({
        name: formName,
        domain: formDomain,
        ip: formIp,
        port: formPort,
        mongoUser: formMongoUser,
        mongoPass: formMongoPass,
      });
      setOpenCreate(false);
      resetForm();
      await fetchServers();
      // Auto-open install-script modal using the fresh token returned from create
      const created = res?.data;
      if (created?._id && created?.installToken) {
        await showScriptFor(created._id, created.installToken);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleEditOpen = (svr: Server) => {
    setCurrentServer(svr);
    setFormName(svr.name);
    setFormUrl(svr.url || "");
    setFormDomain(svr.domain || "");
    setFormIp(svr.ip || "");
    setFormPort(svr.port || 8443);
    setFormMongoUser(svr.mongoUser || "");
    setFormMongoPass(svr.mongoPass || "");
    setOpenEdit(true);
  };

  const handleUpdate = async () => {
    if (!currentServer) return;
    try {
      await updateServer(currentServer._id, {
        name: formName,
        url: formUrl,
        domain: formDomain,
        ip: formIp,
        port: formPort,
        mongoUser: formMongoUser,
        mongoPass: formMongoPass,
      });
      setOpenEdit(false);
      resetForm();
      fetchServers();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(t("common.confirmDelete"))) return;
    try {
      await deleteServer(id);
      fetchServers();
    } catch (err) {
      console.error(err);
    }
  };

  const showScriptFor = async (id: string, token: string) => {
    setScriptLoading(true);
    setCopied(false);
    try {
      const script = await getInstallScript(id, token);
      setScriptContent(script);
      setOpenScript(true);
    } catch (err: any) {
      alert(err?.message || "Failed to get install script");
    } finally {
      setScriptLoading(false);
    }
  };

  const handleGetScript = async (svr: Server) => {
    if (!svr.installToken) {
      const ok = confirm(
        "No active install token for this server. Rotate a new token and get the script?"
      );
      if (!ok) return;
      await handleRotateAndGetScript(svr);
      return;
    }
    await showScriptFor(svr._id, svr.installToken);
  };

  const handleRotateAndGetScript = async (svr: Server) => {
    setScriptLoading(true);
    try {
      const res = await rotateInstallToken(svr._id);
      const token: string | undefined = res?.data?.installToken;
      if (!token) throw new Error("No token returned");
      await fetchServers();
      await showScriptFor(svr._id, token);
    } catch (err: any) {
      alert(err?.message || "Failed to rotate install token");
    } finally {
      setScriptLoading(false);
    }
  };

  const handleCopyScript = () => {
    navigator.clipboard.writeText(scriptContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handleCopyTail = () => {
    navigator.clipboard.writeText("tail -f /root/xray_install.log");
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const getStatusChip = (server: Server) => {
    // Use DB status if no URL yet (pending)
    if (!server.url && server.status === "pending") {
      return <Chip label="Pending" color="warning" size="small" />;
    }

    const liveStatus = statuses[server._id];
    if (liveStatus === "loading") return <CircularProgress size={18} />;
    if (liveStatus === "online")
      return <Chip label="Online" color="success" size="small" />;
    return <Chip label="Offline" color="error" size="small" />;
  };

  return (
    <Box sx={{ display: "flex" }}>
      <Sidebar open={sidebarOpen} setOpen={setSidebarOpen} />
      <Box
        sx={{
          flexGrow: 1, minWidth: 0, overflow: "auto",
          p: 3,
          display: "flex",
          flexDirection: "column",
          alignItems: "stretch",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 2, width: "100%" }}>
          <Typography variant="h4">
            <StorageTwoToneIcon /> {t("serverManagement.title")}
          </Typography>
          <Tooltip title="Refresh status">
            <IconButton onClick={() => checkAllStatuses(servers)} color="primary">
              <RefreshIcon />
            </IconButton>
          </Tooltip>
        </Box>

        {role === "dev" && (
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            sx={{ alignSelf: "flex-start", mb: 2 }}
            onClick={() => setOpenCreate(true)}
          >
            {t("serverManagement.createServer")}
          </Button>
        )}

        <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto" }}>
          <Table sx={{ minWidth: 650 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t("common.name")}</TableCell>
                <TableCell>Domain</TableCell>
                <TableCell>IP</TableCell>
                <TableCell align="center">Status</TableCell>
                {role === "dev" && (
                  <TableCell align="center">{t("common.actions")}</TableCell>
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              {paginatedServers.map((s) => (
                <TableRow key={s._id}>
                  <TableCell>{s.name}</TableCell>
                  <TableCell>{s.domain || "-"}</TableCell>
                  <TableCell>{s.ip || "-"}</TableCell>
                  <TableCell align="center">{getStatusChip(s)}</TableCell>
                  {role === "dev" && (
                    <TableCell align="center">
                    <Tooltip title="Install Script">
                      <IconButton
                        color="secondary"
                        onClick={() => handleGetScript(s)}
                        disabled={scriptLoading}
                      >
                        <TerminalIcon />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Rotate Install Token (re-install)">
                      <IconButton
                        color="warning"
                        onClick={() => handleRotateAndGetScript(s)}
                        disabled={scriptLoading}
                      >
                        <VpnKeyIcon />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Manage Server">
                      <IconButton
                        color="info"
                        onClick={() => navigate(`/servers/${s._id}`)}
                        disabled={!s.url}
                      >
                        <SettingsIcon />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={t("common.edit")}>
                      <IconButton color="primary" onClick={() => handleEditOpen(s)}>
                        <EditIcon />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={t("common.delete")}>
                      <IconButton color="error" onClick={() => handleDelete(s._id)}>
                        <DeleteIcon />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        {servers.length / rowsPerPage > 1 && (
          <Pagination
            count={Math.max(1, Math.ceil(servers.length / rowsPerPage))}
            page={page}
            onChange={(_, value) => setPage(value)}
            sx={{ mt: 2, alignSelf: "flex-end" }}
          />
        )}

        {/* CREATE MODAL */}
        <Dialog open={openCreate} onClose={() => setOpenCreate(false)} maxWidth="sm" fullWidth>
          <DialogTitle>{t("serverManagement.createServer")}</DialogTitle>
          <DialogContent>
            <TextField
              label={t("common.name")}
              placeholder="e.g. Thailand Server 1"
              fullWidth
              margin="normal"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />
            <TextField
              label="Domain"
              placeholder="e.g. pkoneproxy-xray-sg1.x1288.site"
              fullWidth
              margin="normal"
              value={formDomain}
              onChange={(e) => setFormDomain(e.target.value)}
              helperText="Domain for TLS certificate (must point to server IP)"
            />
            <TextField
              label="Server IP"
              placeholder="e.g. 142.91.108.194"
              fullWidth
              margin="normal"
              value={formIp}
              onChange={(e) => setFormIp(e.target.value)}
            />
            <TextField
              label="Xray Port"
              type="number"
              fullWidth
              margin="normal"
              value={formPort}
              onChange={(e) => setFormPort(Number(e.target.value))}
              helperText="VLESS listen port (default: 8443)"
            />
            <TextField
              label="MongoDB Username"
              placeholder="e.g. xray_admin"
              fullWidth
              margin="normal"
              value={formMongoUser}
              onChange={(e) => setFormMongoUser(e.target.value)}
            />
            <TextField
              label="MongoDB Password"
              placeholder="e.g. securepass123"
              fullWidth
              margin="normal"
              value={formMongoPass}
              onChange={(e) => setFormMongoPass(e.target.value)}
              type="password"
            />
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => {
                setOpenCreate(false);
                resetForm();
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button
              onClick={handleCreate}
              variant="contained"
              color="primary"
              disabled={!formName || !formDomain || !formIp || !formMongoUser || !formMongoPass}
            >
              {t("common.create")}
            </Button>
          </DialogActions>
        </Dialog>

        {/* UPDATE MODAL */}
        <Dialog open={openEdit} onClose={() => setOpenEdit(false)} maxWidth="sm" fullWidth>
          <DialogTitle>{t("serverManagement.updateServer")}</DialogTitle>
          <DialogContent>
            <TextField
              label={t("common.name")}
              fullWidth
              margin="normal"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />
            <TextField
              label="Domain"
              fullWidth
              margin="normal"
              value={formDomain}
              onChange={(e) => setFormDomain(e.target.value)}
            />
            <TextField
              label="Server IP"
              fullWidth
              margin="normal"
              value={formIp}
              onChange={(e) => setFormIp(e.target.value)}
            />
            <TextField
              label="Xray Port"
              type="number"
              fullWidth
              margin="normal"
              value={formPort}
              onChange={(e) => setFormPort(Number(e.target.value))}
            />
            <TextField
              label="MongoDB User"
              fullWidth
              margin="normal"
              value={formMongoUser}
              onChange={(e) => setFormMongoUser(e.target.value)}
            />
            <TextField
              label="MongoDB Password"
              type="password"
              fullWidth
              margin="normal"
              value={formMongoPass}
              onChange={(e) => setFormMongoPass(e.target.value)}
            />
            <TextField
              label="Xray API URL"
              fullWidth
              margin="normal"
              value={formUrl}
              onChange={(e) => setFormUrl(e.target.value)}
              helperText="Set automatically after install script runs"
            />
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => {
                setOpenEdit(false);
                resetForm();
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button onClick={handleUpdate} variant="contained" color="primary">
              {t("common.save")}
            </Button>
          </DialogActions>
        </Dialog>

        {/* INSTALL SCRIPT MODAL */}
        <Dialog open={openScript} onClose={() => setOpenScript(false)} maxWidth="md" fullWidth>
          <DialogTitle>Install Script</DialogTitle>
          <DialogContent>
            <Alert severity="info" sx={{ mb: 2 }}>
              SSH to the server and paste this script to install everything automatically.
            </Alert>
            {copied && (
              <Alert severity="success" sx={{ mb: 2 }}>
                Copied to clipboard!
              </Alert>
            )}
            <Box
              sx={{
                backgroundColor: "#1e1e1e",
                color: "#d4d4d4",
                p: 2,
                borderRadius: 1,
                fontFamily: "monospace",
                fontSize: "0.8rem",
                maxHeight: 400,
                overflow: "auto",
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
              }}
            >
              {scriptContent}
            </Box>
            <Box sx={{ mt: 2 }}>
              <Box sx={{ color: "text.secondary", fontSize: "0.85rem", mb: 0.5 }}>
                After pasting the script, run this in another SSH session to watch the install log:
              </Box>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  backgroundColor: "#1e1e1e",
                  color: "#d4d4d4",
                  p: 1.5,
                  borderRadius: 1,
                  fontFamily: "monospace",
                  fontSize: "0.85rem",
                }}
              >
                <Box sx={{ flex: 1 }}>tail -f /root/xray_install.log</Box>
                <Button
                  size="small"
                  onClick={handleCopyTail}
                  variant="outlined"
                  startIcon={<ContentCopyIcon />}
                >
                  Copy
                </Button>
              </Box>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpenScript(false)}>Close</Button>
            <Button
              onClick={handleCopyScript}
              variant="contained"
              color="primary"
              startIcon={<ContentCopyIcon />}
            >
              Copy Script
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Box>
  );
};

export default ServerManagement;
