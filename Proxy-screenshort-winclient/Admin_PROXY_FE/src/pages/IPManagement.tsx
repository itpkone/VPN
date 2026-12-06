import React, { useEffect, useState } from "react";
import {
  Box, Button, Paper, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, IconButton, Pagination, Dialog,
  DialogTitle, DialogContent, DialogActions, TextField, Typography
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DnsTwoToneIcon from '@mui/icons-material/DnsTwoTone';
import DeleteIcon from "@mui/icons-material/Delete";
import Sidebar from "../components/Sidebar";
import { getIp, addIp, deleteIp } from "../service/ip";
import { useTranslation } from "react-i18next";

interface IP {
  _id: string;
  ip: string;
  note: string;
}

const IPManagement: React.FC = () => {
  //const role = localStorage.getItem("role") as "admin" | "user";
  const { t } = useTranslation();

  const [ips, setIps] = useState<IP[]>([]);
  const [page, setPage] = useState(1);
  const [rowsPerPage] = useState(10);

  const [openCreate, setOpenCreate] = useState(false);
  const [formIp, setFormIp] = useState("");
  const [formNote, setFormNote] = useState("");

  const [sidebarOpen, setSidebarOpen] = useState(true);

  const fetchIPs = async () => {
    try {
      const res = await getIp();
      setIps(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchIPs();
  }, []);

  const start = (page - 1) * rowsPerPage;
  const end = start + rowsPerPage;
  const paginatedIps = ips.slice(start, end);

  //Create
  const handleCreate = async () => {
    try {
      const data= {
        ip: formIp,
        note: formNote
      }
      await addIp(data);

      setOpenCreate(false);
      fetchIPs();
      setFormIp("");
      setFormNote("");
    } catch (err) {
      console.error(err);
    }
  };

  // DELETE
  const handleDelete = async (id: string) => {
    if (!confirm(t('common.confirmDelete'))) return;
    try {
      await deleteIp(id);
      fetchIPs();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <Box sx={{ display: "flex" }}>
      <Sidebar open={sidebarOpen} setOpen={setSidebarOpen}/>
      <Box
        sx={{
          flexGrow: 1,
          p: 3,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          width: `calc(100% - ${sidebarOpen ? 240 : 0}px)`,
          boxSizing: 'border-box',
          transition: 'margin-left 0.3s',
          ml: sidebarOpen ? '-20%' : '-40%',
          mr: sidebarOpen ? '-20%' : '-20%',
        }}
      >
        <Typography variant="h4" mb={2}><DnsTwoToneIcon /> {t('ipManagement.title')}</Typography>

        <Button variant="contained" color="primary" sx={{ mb: 2 }} onClick={() => setOpenCreate(true)} >
          <AddIcon sx={{ mr: 1 }} />{t('ipManagement.createWhitelist')}
        </Button>

        <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto" }}>
          <Table sx={{ minWidth: 650 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('ipManagement.ip')}</TableCell>
                <TableCell>{t('ipManagement.note')}</TableCell>
                <TableCell sx={{ textAlign: 'center' }}>{t('common.actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {paginatedIps.map((ip) => (
                <TableRow key={ip._id}>
                  <TableCell>{ip.ip}</TableCell>
                  <TableCell>{ip.note}</TableCell>
                  <TableCell sx={{ textAlign: 'center' }}>
                    <IconButton color="error" onClick={() => handleDelete(ip._id)}>
                      <DeleteIcon />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        {ips.length / rowsPerPage > 1 && (
          <Pagination
            count={Math.max(1, Math.ceil(ips.length / rowsPerPage))}
            page={page}
            onChange={(_, value) => setPage(value)}
            sx={{ mt: 2, alignSelf: "flex-end" }}
          />
        )}

        {/* CREATE MODAL */}
        <Dialog open={openCreate} onClose={() => setOpenCreate(false)}>
          <DialogTitle>{t('ipManagement.createIpWhitelist')}</DialogTitle>
          <DialogContent>
            <TextField
              label={t('ipManagement.ip')}
              fullWidth
              margin="normal"
              value={formIp}
              onChange={(e) => setFormIp(e.target.value)}
            />
            <TextField
              label={t('ipManagement.note')}
              fullWidth
              margin="normal"
              value={formNote}
              onChange={(e) => setFormNote(e.target.value)}
            />

          </DialogContent>
          <DialogActions>
            <Button onClick={() => {
              setOpenCreate(false);
              setFormIp("");
              setFormNote("");
            }}>{t('common.cancel')}</Button>
            <Button onClick={handleCreate} variant="contained" color="primary">{t('common.create')}</Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Box>
  );
};

export default IPManagement;