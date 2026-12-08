import { pkoneWebsiteOptions } from "../utils/websiteAssignments";
import React, { useEffect, useState } from "react";
import {
  Box, Button, Paper, Table, TableBody,TableCell, TableContainer,
  TableHead, TableRow, IconButton, Pagination, Typography
} from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import AddIcon from "@mui/icons-material/Add";
import AdminPanelSettingsTwoToneIcon from '@mui/icons-material/AdminPanelSettingsTwoTone';
import Sidebar from "../components/Sidebar";
import { getUsers, createUser, updateUser, deleteUser } from "../service/user";
import { getWebsites } from "../service/website";
import AdminFormModal from "../components/AdminFormModel";
import SiteFilter from "../components/Sitefilter";
import { useTranslation } from "react-i18next";

interface User {
  _id: string;
  username: string;
  name: string;
  role: "admin" | "user";
  websites: string[];
}

interface Website {
  _id: string;
  name: string;
}

const AdminManagement: React.FC = () => {
  const role = localStorage.getItem("role") as "admin" | "user";
  const { t } = useTranslation();

  const [users, setUsers] = useState<User[]>([]);
  const [availableWebsites, setAvailableWebsites] = useState<Website[]>([]);

  const [page, setPage] = useState(1);
  const [rowsPerPage] = useState(10);

  const [openCreate, setOpenCreate] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [formUsername, setFormUsername] = useState("");
  const [formName, setFormName] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formRole, setFormRole] = useState<"admin" | "user">("admin");
  const [selectedWebsites, setSelectedWebsites] = useState<string[]>([]);
  const [selectedSite, setSelectedSite] = useState("all");

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const fetchUsers = async () => {
    try {
      const siteParam = selectedSite !== "all" ? selectedSite : undefined;
      const res = await getUsers({ role: "admin", site: siteParam });
      const payload = (res.data ?? {}) as { users?: User[]; total?: number };
      setUsers(payload.users ?? []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchWebsites = async () => {
    try {
      const res = await getWebsites();
      const allWebsites: Website[] = res.data || [];

      const webList = JSON.parse(localStorage.getItem("assignedSite") || "[]");
      const filtered = allWebsites.filter((w) => webList.includes(w._id));
      setAvailableWebsites(filtered);
    } catch (err) {
      console.error("fetchWebsites:", err);
    }
  };

  useEffect(() => {
    fetchUsers();
    fetchWebsites();
  },[selectedSite]);

  const start = (page - 1) * rowsPerPage;
  const end = start + rowsPerPage;
  const paginatedUsers = users.slice(start, end);

  const toggleWebsite = (id: string) => {
    setSelectedWebsites((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  //Create
  const handleCreate = async () => {
    try {
      const data = {
        username: formUsername,
        name: formName,
        password: formPassword,
        role: formRole,
        websiteIds: selectedWebsites
      };
      await createUser(data);
      setOpenCreate(false);
      fetchUsers();
      setFormName("");
      setFormUsername("");
      setFormPassword("");
      setFormRole("admin");
      setSelectedWebsites([]);
    } catch (err) {
      console.error(err);
    }
    finally {
      setOpenCreate(false);
    }
  };

  // EDIT
  const handleEditOpen = async (user: User) => {
    try {
      setCurrentUser(user);
      setFormName(user.name);
      setFormUsername(user.username);
      setFormRole(user.role);
      setSelectedWebsites(user.websites);
      setOpenEdit(true);
    } catch (err) {
      console.error(err);
    }
  };

  const handleEditSave = async () => {
    if (!currentUser) return;
    try {

      await updateUser(currentUser._id, {
        username: formUsername,
        name: formName,
        role: formRole,
        websiteIds: selectedWebsites
      });
      setOpenEdit(false);
      fetchUsers();
      setCurrentUser(null);
    } catch (err) {
      console.error(err);
    } finally {
      setOpenEdit(false);
    }
  };

  // DELETE
  const handleDelete = async (id: string) => {
    if (!confirm(t('common.confirmDelete'))) return;
    try {
      await deleteUser(id);
      fetchUsers();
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
        <Typography variant="h4" mb={2}><AdminPanelSettingsTwoToneIcon /> {t('adminManagement.title')}</Typography>

        <Box sx={{
          width: "100%",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          mb: 2
        }}>
          <Button variant="contained" color="primary" onClick={() => { setSelectedWebsites(pkoneWebsiteOptions(availableWebsites).map(website => website._id)); setOpenCreate(true); }}>
            <AddIcon sx={{ mr: 1 }} />{t('adminManagement.createAdmin')}
          </Button>

          <SiteFilter
            websites={availableWebsites}
            selectedSite={selectedSite}
            onChange={setSelectedSite}
          />
        </Box>

        <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto" }}>
          <Table sx={{ minWidth: 650 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('common.username')}</TableCell>
                <TableCell>{t('common.name')}</TableCell>
                <TableCell>{t('common.role')}</TableCell>
                <TableCell sx={{ textAlign: 'center' }}>{t('common.actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {paginatedUsers.map((user) => (
                <TableRow key={user._id}>
                  <TableCell sx={{ fontWeight: 500 }}>{user.username}</TableCell>
                  <TableCell sx={{ fontWeight: 500 }}>{user.name}</TableCell>
                  <TableCell>{user.role}</TableCell>
                  <TableCell sx={{ textAlign: 'center' }}>
                    <IconButton color="primary" onClick={() => handleEditOpen(user)}>
                      <EditIcon />
                    </IconButton>
                    {role == "admin" && (
                      <IconButton color="error" onClick={() => handleDelete(user._id)}>
                        <DeleteIcon />
                      </IconButton>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        {users.length / rowsPerPage > 1 && (
          <Pagination
            count={Math.max(1, Math.ceil(users.length / rowsPerPage))}
            page={page}
            onChange={(_, value) => setPage(value)}
            sx={{ mt: 2, alignSelf: "flex-end" }}
          />
        )}

        {/* CREATE */}
        <AdminFormModal
          mode="create"
          open={openCreate}
          onClose={() => setOpenCreate(false)}
          onSubmit={handleCreate}
          formUsername={formUsername}
          formName={formName}
          formPassword={formPassword}
          formRole={formRole}
          selectedWebsites={selectedWebsites}
          availableWebsites={availableWebsites}
          showPassword={showPassword}
          setFormUsername={setFormUsername}
          setFormName={setFormName}
          setFormPassword={setFormPassword}
          setFormRole={setFormRole}
          toggleWebsite={toggleWebsite}
          setShowPassword={setShowPassword}
          role={role}
        />

        {/* EDIT */}
        <AdminFormModal
          mode="edit"
          open={openEdit}
          onClose={() => setOpenEdit(false)}
          onSubmit={handleEditSave}
          formUsername={formUsername}
          formName={formName}
          formRole={formRole}
          selectedWebsites={selectedWebsites}
          availableWebsites={availableWebsites}
          showPassword={showPassword}
          setFormUsername={setFormUsername}
          setFormName={setFormName}
          setFormRole={setFormRole}
          toggleWebsite={toggleWebsite}
          setShowPassword={setShowPassword}
          role={role}
        />
      </Box>
    </Box>
  );
};

export default AdminManagement;