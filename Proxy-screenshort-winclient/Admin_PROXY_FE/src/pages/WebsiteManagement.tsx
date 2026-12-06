import React, { useEffect, useState } from "react";
import {
  Box, Button, Paper, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, IconButton, Pagination, Typography,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField,
} from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import AddIcon from "@mui/icons-material/Add";
import LanguageIcon from "@mui/icons-material/Language";
import Swal from "sweetalert2";
import Sidebar from "../components/Sidebar";
import {
  getWebsites, createWebsite, updateWebsite, deleteWebsite,
} from "../service/website";
import { useTranslation } from "react-i18next";

interface Website {
  _id: string;
  name: string;
}

const WebsiteManagement: React.FC = () => {
  const { t } = useTranslation();
  const isDev = localStorage.getItem("role") === "dev";

  const [websites, setWebsites] = useState<Website[]>([]);
  const [page, setPage] = useState(1);
  const rowsPerPage = 10;
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [openForm, setOpenForm] = useState(false);
  const [editing, setEditing] = useState<Website | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const fetchWebsites = async () => {
    try {
      const res: any = await getWebsites();
      const list = Array.isArray(res) ? res : (res?.data ?? []);
      setWebsites(list);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchWebsites();
  }, []);

  const start = (page - 1) * rowsPerPage;
  const paginated = websites.slice(start, start + rowsPerPage);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setOpenForm(true);
  };

  const openEdit = (w: Website) => {
    setEditing(w);
    setName(w.name);
    setOpenForm(true);
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      if (editing) {
        await updateWebsite(editing._id, { name: trimmed });
      } else {
        await createWebsite({ name: trimmed });
      }
      setOpenForm(false);
      setEditing(null);
      setName("");
      fetchWebsites();
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (w: Website) => {
    const result = await Swal.fire({
      icon: "warning",
      title: t("common.confirmDelete"),
      text: w.name,
      showCancelButton: true,
      confirmButtonText: t("common.delete"),
      cancelButtonText: t("common.cancel"),
      confirmButtonColor: "#d33",
    });
    if (!result.isConfirmed) return;
    try {
      await deleteWebsite(w._id);
      fetchWebsites();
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
            <LanguageIcon sx={{ verticalAlign: "middle", mr: 1 }} />
            {t("sidebar.websiteManagement")}
          </Typography>
          {isDev && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
              {t("common.create")}
            </Button>
          )}
        </Box>

        <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto", mt: 2 }}>
          <Table sx={{ minWidth: 650 }}>
            <TableHead>
              <TableRow>
                <TableCell>No</TableCell>
                <TableCell>{t("common.name")}</TableCell>
                {isDev && <TableCell sx={{ textAlign: "center" }}>{t("common.actions")}</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {paginated.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={isDev ? 3 : 2} sx={{ textAlign: "center", py: 4 }}>
                    {t("common.noData")}
                  </TableCell>
                </TableRow>
              ) : (
                paginated.map((w, idx) => (
                  <TableRow key={w._id}>
                    <TableCell sx={{ fontWeight: 500 }}>{start + idx + 1}</TableCell>
                    <TableCell>{w.name}</TableCell>
                    {isDev && (
                      <TableCell sx={{ textAlign: "center" }}>
                        <IconButton color="primary" onClick={() => openEdit(w)}>
                          <EditIcon />
                        </IconButton>
                        <IconButton color="error" onClick={() => handleDelete(w)}>
                          <DeleteIcon />
                        </IconButton>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>

        {websites.length / rowsPerPage > 1 && (
          <Pagination
            count={Math.max(1, Math.ceil(websites.length / rowsPerPage))}
            page={page}
            onChange={(_, value) => setPage(value)}
            sx={{ mt: 2, alignSelf: "flex-end" }}
          />
        )}

        <Dialog open={openForm} onClose={() => setOpenForm(false)} fullWidth maxWidth="sm">
          <DialogTitle>
            {editing ? t("common.edit") : t("common.create")} — {t("sidebar.websiteManagement")}
          </DialogTitle>
          <DialogContent>
            <TextField
              autoFocus
              margin="dense"
              fullWidth
              label={t("common.name")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleSave(); }}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpenForm(false)}>{t("common.cancel")}</Button>
            <Button variant="contained" onClick={handleSave} disabled={saving || !name.trim()}>
              {t("common.save")}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Box>
  );
};

export default WebsiteManagement;
