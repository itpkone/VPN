import React, { useEffect, useState } from "react";
import {
  Box, Button, Paper, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, IconButton, Pagination, Dialog,
  DialogTitle, DialogContent, DialogActions, TextField, Typography,
  CircularProgress, Chip, List, ListItem, ListItemText
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import SyncIcon from "@mui/icons-material/Sync";
import BlockTwoToneIcon from "@mui/icons-material/BlockTwoTone";
import DeleteIcon from "@mui/icons-material/Delete";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ErrorIcon from "@mui/icons-material/Error";
import Sidebar from "../components/Sidebar";
import {
  getBlockList, addBlockList, deleteBlockList, resyncBlockList,
  type ResyncPayload,
} from "../service/blacklist";
import { getServers } from "../service/server";
import type { Server } from "../types/types";
import { useTranslation } from "react-i18next";

type SyncResult = {
  server: string;
  status: "success" | "error";
  message?: string;
};

const BlackListManagement: React.FC = () => {
  const { t } = useTranslation();
  const isDev = localStorage.getItem("role") === "dev";

  const [domains, setDomains] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [rowsPerPage] = useState(10);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  // Add dialog
  const [openCreate, setOpenCreate] = useState(false);
  const [formDomain, setFormDomain] = useState("");

  // Update blocklist dialog
  const [openConfirm, setOpenConfirm] = useState(false);
  const [servers, setServers] = useState<Server[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncResults, setSyncResults] = useState<SyncResult[]>([]);

  const fetchDomains = async () => {
    try {
      const res = await getBlockList();
      const sorted = [...res.data].sort((a, b) =>
        a.localeCompare(b, "en", { sensitivity: "base" })
      );
      setDomains(sorted);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchDomains();
  }, []);

  const start = (page - 1) * rowsPerPage;
  const end = start + rowsPerPage;
  const paginatedDomains = domains.slice(start, end);

  // Add to BE_PROXY list
  const handleCreate = async () => {
    if (!isDev) return;
    if (!formDomain.trim()) return;
    try {
      await addBlockList({ domain: formDomain.trim() });
      setOpenCreate(false);
      setFormDomain("");
      fetchDomains();
    } catch (err) {
      console.error(err);
    }
  };

  // Delete from BE_PROXY list
  const handleDelete = async (domain: string) => {
    if (!isDev) return;
    if (!confirm(t("common.confirmDelete"))) return;
    try {
      await deleteBlockList(domain);
      fetchDomains();
    } catch (err) {
      console.error(err);
    }
  };

  // Open confirm dialog — load server list
  const handleOpenConfirm = async () => {
    if (!isDev) return;
    setSyncResults([]);
    try {
      const res = await getServers();
      setServers(res.data ?? []);
    } catch {
      setServers([]);
    }
    setOpenConfirm(true);
  };

  // Push blocklist to all BE_XRAY_CLIENT servers.
  //
  // Calls BE_PROXY /blocklist/resync which loops server-side. Doing this from
  // the browser directly was the previous approach — it failed with CORS + also
  // leaked the x-api-key into frontend config. BE_PROXY holds the key server-side
  // and returns per-server pass/fail we map back to the UI table by URL.
  const handleSync = async () => {
    if (!isDev) return;
    setSyncing(true);
    setSyncResults([]);

    try {
      const res = await resyncBlockList();
      const payload = res?.data as ResyncPayload | undefined;
      const perServer = payload?.results ?? [];

      // Map backend result (keyed by xrayApiUrl) back to UI rows (keyed by
      // server.name). Any server not returned by backend is marked error so
      // the admin sees exactly which nodes were reachable.
      const mapped: SyncResult[] = servers.map((s) => {
        const hit = perServer.find((r) => r.xrayApiUrl === s.url);
        if (!hit) {
          return { server: s.name, status: "error", message: "Server not online / not targeted" };
        }
        return hit.ok
          ? { server: s.name, status: "success" }
          : { server: s.name, status: "error", message: hit.error ?? "Push failed" };
      });

      setSyncResults(mapped);
    } catch (err: any) {
      // Full request failed — mark all rows error so admin knows to retry
      setSyncResults(
        servers.map((s) => ({
          server: s.name,
          status: "error",
          message: err?.response?.data?.message ?? err?.message ?? "Resync failed",
        }))
      );
    } finally {
      setSyncing(false);
    }
  };

  const allDone = syncResults.length > 0 && !syncing;

  return (
    <Box sx={{ display: "flex" }}>
      <Sidebar open={sidebarOpen} setOpen={setSidebarOpen} />
      <Box sx={{ flexGrow: 1, minWidth: 0, overflow: "auto", p: 3, display: "flex", flexDirection: "column", alignItems: "stretch" }}>

        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, mb: 2 }}>
          <Typography variant="h4">
            <BlockTwoToneIcon /> {t("blacklistManagement.title")}
          </Typography>
          {isDev && <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            <Button
              variant="contained"
              color="primary"
              startIcon={<AddIcon />}
              onClick={() => setOpenCreate(true)}
            >
              {t("blacklistManagement.addBlacklist")}
            </Button>
            <Button
              variant="outlined"
              color="warning"
              startIcon={<SyncIcon />}
              onClick={handleOpenConfirm}
            >
              Update Blocklist
            </Button>
          </Box>}
        </Box>

        <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto" }}>
          <Table sx={{ minWidth: 650 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t("blacklistManagement.no")}</TableCell>
                <TableCell>{t("blacklistManagement.url")}</TableCell>
                {isDev && <TableCell sx={{ textAlign: "center" }}>{t("common.actions")}</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {paginatedDomains.map((domain, index) => (
                <TableRow key={domain}>
                  <TableCell>{start + index + 1}</TableCell>
                  <TableCell>{domain}</TableCell>
                  {isDev && <TableCell sx={{ textAlign: "center" }}>
                    <IconButton color="error" onClick={() => handleDelete(domain)}>
                      <DeleteIcon />
                    </IconButton>
                  </TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        {domains.length / rowsPerPage > 1 && (
          <Pagination
            count={Math.max(1, Math.ceil(domains.length / rowsPerPage))}
            page={page}
            onChange={(_, value) => setPage(value)}
            sx={{ mt: 2, alignSelf: "flex-end" }}
          />
        )}

        {/* ADD DOMAIN DIALOG */}
        <Dialog open={openCreate} onClose={() => setOpenCreate(false)}>
          <DialogTitle>{t("blacklistManagement.createBlacklist")}</DialogTitle>
          <DialogContent>
            <TextField
              label={t("blacklistManagement.url")}
              fullWidth
              margin="normal"
              value={formDomain}
              onChange={(e) => setFormDomain(e.target.value)}
              sx={{ width: "550px" }}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => { setOpenCreate(false); setFormDomain(""); }}>
              {t("common.cancel")}
            </Button>
            <Button onClick={handleCreate} variant="contained" color="primary">
              {t("common.create")}
            </Button>
          </DialogActions>
        </Dialog>

        {/* UPDATE BLOCKLIST CONFIRM DIALOG */}
        <Dialog open={openConfirm} onClose={() => { if (!syncing) setOpenConfirm(false); }} maxWidth="sm" fullWidth>
          <DialogTitle>Update Blocklist to All Servers</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary" mb={2}>
              Push {domains.length} domain(s) to {servers.length} server(s):
            </Typography>

            <List dense>
              {servers.map((s) => {
                const result = syncResults.find((r) => r.server === s.name);
                return (
                  <ListItem key={s._id} sx={{ py: 0.5 }}
                    secondaryAction={
                      result ? (
                        <Chip
                          size="small"
                          icon={result.status === "success" ? <CheckCircleIcon /> : <ErrorIcon />}
                          label={result.status === "success" ? "OK" : "Failed"}
                          color={result.status === "success" ? "success" : "error"}
                        />
                      ) : syncing ? (
                        <CircularProgress size={16} />
                      ) : null
                    }
                  >
                    <ListItemText primary={s.name} secondary={s.url} />
                  </ListItem>
                );
              })}
            </List>

            {servers.length === 0 && (
              <Typography color="text.secondary">No servers found.</Typography>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpenConfirm(false)} disabled={syncing}>
              {allDone ? t("common.close") : t("common.cancel")}
            </Button>
            {!allDone && (
              <Button
                onClick={handleSync}
                variant="contained"
                color="warning"
                disabled={syncing || servers.length === 0}
                startIcon={syncing ? <CircularProgress size={16} color="inherit" /> : <SyncIcon />}
              >
                {syncing ? "Syncing..." : "Confirm Push"}
              </Button>
            )}
          </DialogActions>
        </Dialog>

      </Box>
    </Box>
  );
};

export default BlackListManagement;
