import ClientRelease from "../components/ClientRelease";
import React, { useEffect, useState } from "react";
import {
  Alert, Box, Button, TextField, Paper, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, IconButton, Pagination, Typography,
} from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import AddIcon from "@mui/icons-material/Add";
import SettingsTwoToneIcon from "@mui/icons-material/SettingsTwoTone";
import Sidebar from "../components/Sidebar";
import { getSettings, createSetting, updateSetting, getVpnRateLimit, saveVpnRateLimit } from "../service/setting";
import SettingFormModal from "../components/SettingFormModel";
import type { Setting } from "../types/types";
import { useTranslation } from "react-i18next";
import { isValidInterval } from "../utils/settings";

const SettingManagement: React.FC = () => {
  const { t } = useTranslation();
  const [setting, setSetting] = useState<Setting[]>([]);
  const [page, setPage] = useState(1);
  const [rowsPerPage] = useState(10);
  const [openCreate, setOpenCreate] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);
  const [currentSetting, setCurrentSetting] = useState<Setting | null>(null);
  const [formInterval, setFormInterval] = useState<number>(30);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [backendRelease, setBackendRelease] = useState<string | null>(null);
  const [vpnLimit, setVpnLimit] = useState("");
  const [savedVpnLimit, setSavedVpnLimit] = useState<number>();
  const [savingVpnLimit, setSavingVpnLimit] = useState(false);
  const [vpnLimitMessage, setVpnLimitMessage] = useState("");
  const [vpnLimitError, setVpnLimitError] = useState(false);
  const numericLimit = Number(vpnLimit);
  const validLimit = Number.isInteger(numericLimit) && numericLimit >= 300 && numericLimit <= 3000;

  const handleSaveVpnLimit = async () => {
    if (!validLimit) return;
    setSavingVpnLimit(true);
    setVpnLimitMessage("");
    try {
      const saved = await saveVpnRateLimit(numericLimit);
      setSavedVpnLimit(saved);
      setVpnLimit(String(saved));
      setVpnLimitError(false);
      setVpnLimitMessage("VPN rate limit saved.");
    } catch {
      setVpnLimitError(true);
      setVpnLimitMessage("Could not save the VPN rate limit.");
    } finally {
      setSavingVpnLimit(false);
    }
  };

  const fetchSettings = async () => {
    try {
      const res: any = await getSettings();
      setSetting(res);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchSettings();
    getVpnRateLimit().then(({ requestsPerMinute, release }) => {
      setSavedVpnLimit(requestsPerMinute);
      setVpnLimit(String(requestsPerMinute));
      setBackendRelease(release);
    }).catch(() => {
      setVpnLimitError(true);
      setVpnLimitMessage("Could not load the VPN rate limit.");
    });
  }, []);

  const start = (page - 1) * rowsPerPage;
  const end = start + rowsPerPage;
  const paginatedSettings = setting.slice(start, end);

  const handleEditOpen = async (s: Setting) => {
    try {
      setCurrentSetting(s);
      setFormInterval(Number(s.interval));
      setOpenEdit(true);
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateSave = async () => {
    if (!isValidInterval(formInterval)) return;
    try {
      await createSetting({ interval: formInterval });
      setOpenCreate(false);
      setFormInterval(30);
      fetchSettings();
    } catch (err) {
      console.error(err);
    }
  };

  const handleEditSave = async () => {
    if (!currentSetting || !isValidInterval(formInterval)) return;
    try {
      await updateSetting(currentSetting._id, { interval: formInterval });
      setOpenEdit(false);
      fetchSettings();
      setCurrentSetting(null);
    } catch (err) {
      console.error(err);
    }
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
        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, mb: 2 }}>
          <Typography variant="h4">
            <SettingsTwoToneIcon /> {t('sidebar.settingManagement')}
          </Typography>
          {setting.length === 0 && (
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => { setFormInterval(30); setOpenCreate(true); }}
            >
              {t('common.create')}
            </Button>
          )}
        </Box>

        <ClientRelease platform="windows" />
        <ClientRelease platform="mac" />
        <Paper sx={{ p: 2, mb: 2 }}>
          <Typography variant="h6">VPN rate limit</Typography>
          <Typography variant="body2" color="text.secondary" mb={2}>
            Backend release {backendRelease ?? "unavailable"}
          </Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 2 }}>
            <TextField
              size="small"
              label="Check-user requests per minute per IP"
              type="number"
              value={vpnLimit}
              disabled={savedVpnLimit === undefined || savingVpnLimit}
              onChange={event => { setVpnLimit(event.target.value); setVpnLimitMessage(""); }}
              error={savedVpnLimit !== undefined && !validLimit}
              helperText="300 to 3,000 requests. Default is 600."
              sx={{ width: 320, maxWidth: "100%" }}
            />
            <Button
              variant="contained"
              disabled={!validLimit || savedVpnLimit === undefined || numericLimit === savedVpnLimit || savingVpnLimit}
              onClick={handleSaveVpnLimit}
            >
              {t('common.save')}
            </Button>
          </Box>
          {vpnLimitMessage && <Alert severity={vpnLimitError ? "error" : "success"} sx={{ mt: 2 }}>{vpnLimitMessage}</Alert>}
        </Paper>

        <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto", mt: 2 }}>
          <Table sx={{ minWidth: 650 }}>
            <TableHead>
              <TableRow>
                <TableCell>No</TableCell>
                <TableCell>{t('settingManagement.interval')}</TableCell>
                <TableCell sx={{ textAlign: "center" }}>{t('common.actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {paginatedSettings.map((set, idx) => (
                <TableRow key={set._id}>
                  <TableCell sx={{ fontWeight: 500 }}>{start + idx + 1}</TableCell>
                  <TableCell>{set.interval}</TableCell>
                  <TableCell sx={{ textAlign: "center" }}>
                    <IconButton color="primary" onClick={() => handleEditOpen(set)}>
                      <EditIcon />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        {setting.length / rowsPerPage > 1 && (
          <Pagination
            count={Math.max(1, Math.ceil(setting.length / rowsPerPage))}
            page={page}
            onChange={(_, value) => setPage(value)}
            sx={{ mt: 2, alignSelf: "flex-end" }}
          />
        )}

        <SettingFormModal
          open={openCreate}
          onClose={() => setOpenCreate(false)}
          onSubmit={handleCreateSave}
          formInterval={formInterval}
          setFormInterval={setFormInterval}
        />

        <SettingFormModal
          open={openEdit}
          onClose={() => setOpenEdit(false)}
          onSubmit={handleEditSave}
          formInterval={formInterval}
          setFormInterval={setFormInterval}
        />
      </Box>
    </Box>
  );
};

export default SettingManagement;
