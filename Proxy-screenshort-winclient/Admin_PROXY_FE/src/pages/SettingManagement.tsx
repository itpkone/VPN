import React, { useEffect, useState } from "react";
import {
  Box, Button, Paper, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, IconButton, Pagination, Typography,
} from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import AddIcon from "@mui/icons-material/Add";
import SettingsTwoToneIcon from "@mui/icons-material/SettingsTwoTone";
import Sidebar from "../components/Sidebar";
import { getSettings, createSetting, updateSetting } from "../service/setting";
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
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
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
