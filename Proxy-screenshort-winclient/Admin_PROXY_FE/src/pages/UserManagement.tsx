import { pkoneWebsiteOptions } from "../utils/websiteAssignments";
import React, { useEffect, useMemo, useState } from "react";
import {
  Box, Button, Paper, Table, TableBody, TableCell, TableContainer, Switch,
  TableHead, TableRow, IconButton, Pagination, TextField, Typography, Checkbox, MenuItem,
} from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import VisibilityIcon from "@mui/icons-material/Visibility";
import LockResetIcon from "@mui/icons-material/LockReset";
import GroupTwoToneIcon from '@mui/icons-material/GroupTwoTone';
import Sidebar from "../components/Sidebar";
import { getUsers, createUser, updateUser, deleteUser, resetUserOtp } from "../service/user";
import { getWebsites } from "../service/website";
import { type User, type Website } from "../types/types";
import UserFormModal from "../components/UserFormModel";
import SiteFilter from "../components/Sitefilter";
import UserScreensDialog from "../components/UserScreenDialog";
import { canViewScreen as canViewScreenFor, creatableRoles, canMutateTarget, visibleRoles } from "../utils/roles";
import { getGroups } from "../service/group";
import type { Group } from "../types/group";
import { useTranslation } from "react-i18next";


const UserManagement: React.FC<{ accountType?: "user" | "admin" }> = ({ accountType = "user" }) => {
  const role = localStorage.getItem("role") as "admin" | "dev" | "user" | "manager" | "oa" | "trainer" | "leader" | "it-hardware";
  const { t } = useTranslation();

    // Capability derivation (mirrors BE utils/rank):
  //  - canViewScreen: dev/manager/leader/oa/trainer may view within their scope.
  //  - canCreateAcc:   create accounts — oa counts too, but only creating `oa`.
  //  - edit/delete/status are per-row: OA may manage user/trainer/leader/manager,
  //    so each action checks canMutateTarget(role, row.role) (BE enforces the same).
  const canViewScreen = canViewScreenFor(role);
  const allowedCreateRoles = creatableRoles(role).filter(r => accountType === 'user' ? r === 'user' : r !== 'user');
  const defaultRole = allowedCreateRoles[0] ?? (accountType === 'user' ? 'user' : 'trainer');
  const canCreateAcc = allowedCreateRoles.length > 0;
  // Only dev may change the 2FA requirement. Hardware may reset VPN enrollment.
  const canManage2FA = role === "dev";
  const canResetOtp = accountType === "user" && (role === "dev" || role === "it-hardware");

  // Roles the current admin may filter by (own rank and below; global roles see
  // all) — mirrors the BE rank guard in list(), so we never offer a role the
  // server would just return empty for.
  const roleOptions = useMemo(() => visibleRoles(role).filter(r => accountType === 'user' ? r === 'user' : r !== 'user'), [role, accountType]);

  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [rowsPerPage] = useState(10);

  const [openCreate, setOpenCreate] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [formUsername, setFormUsername] = useState("");
  const [formName, setFormName] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formStartTime, setFormStartTime] = useState("");
  const [formEndTime, setFormEndTime] = useState("");
  const [formRole, setFormRole] = useState<string>(defaultRole);
  const [formGroupId, setFormGroupId] = useState<string>("");
  const [availableWebsites, setAvailableWebsites] = useState<Website[]>([]);
  const [selectedWebsites, setSelectedWebsites] = useState<string[]>([]);
  const [selectedSite, setSelectedSite] = useState("all");

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string>("all");
  const [selectedRole, setSelectedRole] = useState<string>("all");

  // screenshot dialog
  const [screensOpen, setScreensOpen] = useState(false);
  const [selectedUsername, setSelectedUsername] = useState<string | null>(null);

  // selection
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [formError, setFormError] = useState("");

  // Server-side pagination: BE applies rank + website scope, de-dupes by
  // username (highest-rank record wins), and returns just the current page.
  const fetchUsers = async () => {
    try {
      const res = await getUsers({
        accountType,
        role: selectedRole !== "all" ? (selectedRole as any) : undefined,
        site: selectedSite !== "all" ? selectedSite : undefined,
        group: selectedGroup !== "all" ? selectedGroup : undefined,
        search: debouncedSearch.trim() || undefined,
        page,
        limit: rowsPerPage,
      });
      const payload = (res.data ?? {}) as { users?: User[]; total?: number };
      setUsers(payload.users ?? []);
      setTotal(payload.total ?? 0);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchWebsites = async () => {
    try {
      const res = await getWebsites();
      const allWebsites: Website[] = res.data || [];

      setAvailableWebsites(allWebsites); // API applies the current account's scope.
    } catch (err) {
      console.error("fetchWebsites:", err);
    }
  };

  const fetchGroupsList = async () => {
    try {
      const res = await getGroups();
      setGroups(res.data ?? []);
    } catch (err) {
      console.error("fetchGroupsList:", err);
      setGroups([]);
    }
  };

  useEffect(() => {
    fetchGroupsList();
  }, []);

  // Debounce the search box so we don't hit the API on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm), 400);
    return () => clearTimeout(t);
  }, [searchTerm]);

  // Any filter change → back to page 1.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, selectedGroup, selectedSite, selectedRole]);

  // Refetch the current page whenever the page or a filter changes (server-side).
  useEffect(() => {
    fetchUsers();
  }, [page, debouncedSearch, selectedGroup, selectedSite, selectedRole]);

  useEffect(() => {
    fetchWebsites();
  }, [selectedSite]);

  // Server already applied filters + de-dupe; "select all" acts on the
  // current page (we no longer hold every row in the browser).
  const pageIds = useMemo(() => users.map((u) => u._id), [users]);

  const allFilteredSelected = pageIds.length > 0 && pageIds.every((id) => selectedUserIds.includes(id));
  const someFilteredSelected = pageIds.some((id) => selectedUserIds.includes(id));

  const toggleSelectAllFiltered = (checked: boolean) => {
    if (checked) {
      setSelectedUserIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    } else {
      setSelectedUserIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedUserIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  useEffect(() => {
    setSelectedUserIds([]);
  }, [selectedGroup, debouncedSearch, selectedSite, selectedRole]);

  const fromRecord = total === 0 ? 0 : (page - 1) * rowsPerPage + 1;
  const toRecord = (page - 1) * rowsPerPage + users.length;

  const toggleWebsite = (id: string) => {
    setSelectedWebsites((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  //Create
  const handleCreate = async () => {
    if (!formUsername.trim() || !formName.trim() || !formPassword.trim()) return;
    setFormError("");
    try {
      const data = {
        username: formUsername.trim(),
        name: formName.trim(),
        password: formPassword,
        role: formRole,
        start_time: formStartTime,
        end_time: formEndTime,
        websiteIds: selectedWebsites,
        status: true,
        group_id: formGroupId || null,
      };
      await createUser(data);
      setOpenCreate(false);
      fetchUsers();
      setFormName("");
      setFormUsername("");
      setFormPassword("");
      setFormStartTime("");
      setFormEndTime("");
      setFormRole(defaultRole);
      setSelectedWebsites([]);
      setFormGroupId("");
    } catch (err: any) {
      setFormError(err?.response?.data?.message || err?.message || "Failed to create user.");
    }
  };

  // EDIT
  const handleEditOpen = async (user: User) => {
    setFormError("");
    try {
      setCurrentUser(user);
      setFormName(user.name);
      setFormUsername(user.username);
      setFormPassword(user.password || "");
      setFormRole(user.role);
      setFormStartTime(user.start_time || "");
      setFormEndTime(user.end_time || "");
      setSelectedWebsites(user.websites);
      setFormGroupId(user.group_id?._id || "");
      setOpenEdit(true);
    } catch (err) {
      console.error(err);
    }
  };

  const handleEditSave = async () => {
    if (!currentUser) return;
    setFormError("");
    const payload: any = {
      name: formName,
      role: formRole,
      start_time: formStartTime,
      end_time: formEndTime,
      websiteIds: selectedWebsites,
      group_id: formGroupId || null,
    };
    if (formPassword && formPassword.trim() !== "") {
      payload.password = formPassword;
    }
    try {
      await updateUser(currentUser._id, payload);
      setOpenEdit(false);
      fetchUsers();
      setCurrentUser(null);
      setFormStartTime("");
      setFormEndTime("");
      setSelectedWebsites([]);
      setFormGroupId("");
      setFormPassword("");
    } catch (err: any) {
      setFormError(err?.response?.data?.message || err?.message || "Failed to update user.");
    }
  };

  const handleToggleStatus = async (user: User) => {
    const currentStatus = user.status ?? true;
    const newStatus = !currentStatus;

    try {
      const update = await updateUser(user._id, {
        status: newStatus,
      });
      if (update.status === "success") {
        setUsers((prev) =>
          prev.map((u) => u._id === user._id ? { ...u, status: newStatus } : u)
        );
      }
    } catch (err) {
      console.error(err);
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

  // RESET OTP — wipe the member's 2FA secret + enrollment so they set up
  // Google Authenticator again on their next connect.
  const handleResetOtp = async (user: User) => {
    if (!confirm(t('userManagement.confirmResetOtp'))) return;
    try {
      await resetUserOtp(user._id);
      setUsers((prev) => prev.map((u) => (u._id === user._id ? { ...u, totpEnrolled: false } : u)));
    } catch (err) {
      console.error(err);
    }
  };

  // Toggle whether Google Authenticator is required for this member.
  const handleToggle2fa = async (user: User) => {
    const next = !user.totpEnabled;
    try {
      const res = await updateUser(user._id, { totpEnabled: next });
      if (res.status === "success") {
        setUsers((prev) => prev.map((u) => (u._id === user._id ? { ...u, totpEnabled: next } : u)));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const resetForm = () => {
    setCurrentUser(null);
    setFormUsername("");
    setFormName("");
    setFormPassword("");
    setFormStartTime("");
    setFormEndTime("");
    setFormRole(defaultRole);
    setFormGroupId("");
    setSelectedWebsites([]);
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
        <Typography variant="h4" mb={2}> <GroupTwoToneIcon /> {t(accountType === 'user' ? 'userManagement.title' : 'userManagement.adminTitle')}</Typography>

        <Box sx={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
          {canCreateAcc && (
            <Box sx={{ display: "flex", gap: 2 }}>
              <Button variant="contained" color="primary" sx={{ mb: 2 }} onClick={() => { setFormError(""); setSelectedWebsites(pkoneWebsiteOptions(availableWebsites).map(website => website._id)); setOpenCreate(true); }} >
                <AddIcon sx={{ mr: 1 }} />{t(accountType === 'user' ? 'userManagement.createUser' : 'userManagement.createAdmin')}
              </Button>
            </Box>
          )}
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <TextField
              select
              size="small"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              sx={{ mr: 2, minWidth: 140, textAlign: "left" }}
            >
              <MenuItem value="all">{t('common.allRoles')}</MenuItem>
              {roleOptions.map((r) => (
                <MenuItem key={r} value={r}>
                  {t(`roles.${r}`)}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              size="small"
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              sx={{ mr: 2, minWidth: 200, textAlign: "left" }}
            >
              <MenuItem value="all">{t('common.allGroups')}</MenuItem>
              {groups.map((g) => (
                <MenuItem key={g._id} value={g._id}>
                  {g.name} - ( {g.users?.length ?? 0} {t('common.people')})
                </MenuItem>
              ))}
            </TextField>

            <TextField
              placeholder={t('userManagement.searchPlaceholder')}
              size="small"
              value={searchTerm}
              sx={{ mr: 2 }}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <SiteFilter
              websites={availableWebsites}
              selectedSite={selectedSite}
              onChange={setSelectedSite}
            />
          </Box>
        </Box>

        <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto" }}>
          <Table sx={{ minWidth: 650 }}>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">
                  <Checkbox
                    checked={allFilteredSelected}
                    indeterminate={someFilteredSelected && !allFilteredSelected}
                    onChange={(e) => toggleSelectAllFiltered(e.target.checked)}
                  />
                </TableCell>
                <TableCell>{t('common.name')}</TableCell>
                <TableCell>{t('common.role')}</TableCell>
                <TableCell>{t('common.group')}</TableCell>
                <TableCell>{t('common.status')}</TableCell>
                <TableCell>{t('common.toggleStatus')}</TableCell>
                {canManage2FA && (
                  <TableCell sx={{ textAlign: 'center' }}>{t('userManagement.twoFactor')}</TableCell>
                )}
                <TableCell sx={{ textAlign: 'center' }}>{t('common.actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {users.map((user) => (
                <TableRow key={user._id}>
                  <TableCell padding="checkbox">
                    <Checkbox
                      checked={selectedUserIds.includes(user._id)}
                      onChange={() => toggleSelectOne(user._id)}
                    />
                  </TableCell>
                  <TableCell sx={{ fontWeight: 500 }}>{user.username}</TableCell>
                  <TableCell>{t(`roles.${user.role}`)}</TableCell>
                  <TableCell>
                    {user.group_id
                      ? `${user.group_id.name} - ${user.group_id?.server?.name ?? ""}`
                      : `N/A`}
                  </TableCell>

                  <TableCell sx={{ fontWeight: 400, color: user.status ? 'green' : 'red' }}>{user.status ? "True" : "False"}</TableCell>
                  <TableCell>
                    <Switch
                      checked={user.status}
                      disabled={!canMutateTarget(role, user.role)}
                      onChange={() => handleToggleStatus(user)}
                    />
                  </TableCell>
                  {canManage2FA && (
                  <TableCell sx={{ textAlign: 'center' }}>
                    <Switch
                      size="small"
                      checked={!!user.totpEnabled}
                      onChange={() => handleToggle2fa(user)}
                    />
                    {user.totpEnabled && (
                      <Typography variant="caption" display="block"
                        color={user.totpEnrolled ? 'success.main' : 'warning.main'}>
                        {user.totpEnrolled ? t('userManagement.enrolled') : t('userManagement.notEnrolled')}
                      </Typography>
                    )}
                  </TableCell>
                  )}
                  <TableCell sx={{ textAlign: 'center' }}>
                    {canViewScreen && (
                      <IconButton color="info" onClick={() => { setSelectedUsername(user.username); setScreensOpen(true); }}>
                        <VisibilityIcon />
                      </IconButton>
                    )}
                    {canMutateTarget(role, user.role) && (
                      <IconButton color="primary" onClick={() => handleEditOpen(user)}>
                        <EditIcon />
                      </IconButton>
                    )}
                    {canResetOtp && canMutateTarget(role, user.role) && (
                      <IconButton color="warning" title={t('userManagement.resetOtp')} onClick={() => handleResetOtp(user)}>
                        <LockResetIcon />
                      </IconButton>
                    )}
                    {canMutateTarget(role, user.role) && (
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

        <Box sx={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", mt: 2 }}>
          <Typography variant="body2" sx={{ color: "text.primary" }}>
            {fromRecord} to {toRecord} of {total} records
          </Typography>

          {total > rowsPerPage && (
            <Pagination
              count={Math.max(1, Math.ceil(total / rowsPerPage))}
              page={page}
              onChange={(_, value) => setPage(value)}
            />
          )}
        </Box>

        {/* CREATE */}
        <UserFormModal
          accountType={accountType}
          mode="create"
          open={openCreate}
          onClose={() => {
            setOpenCreate(false);
            resetForm();
          }}
          onSubmit={handleCreate}
          error={formError}
          formUsername={formUsername}
          formName={formName}
          formPassword={formPassword}
          formStartTime={formStartTime}
          formEndTime={formEndTime}
          formRole={formRole}
          role={role}
          formGroupId={formGroupId}
          setFormGroupId={setFormGroupId}
          availableGroups={groups}
          selectedWebsites={selectedWebsites}
          availableWebsites={availableWebsites}
          setFormUsername={setFormUsername}
          setFormName={setFormName}
          setFormPassword={setFormPassword}
          setFormStartTime={setFormStartTime}
          setFormEndTime={setFormEndTime}
          setFormRole={setFormRole}
          toggleWebsite={toggleWebsite}
        />

        {/* EDIT */}
        <UserFormModal
          accountType={accountType}
          mode="edit"
          open={openEdit}
          onClose={() => {
            setOpenEdit(false)
            resetForm();
          }}
          onSubmit={handleEditSave}
          error={formError}
          formUsername={formUsername}
          formName={formName}
          formPassword={formPassword}
          formStartTime={formStartTime}
          formEndTime={formEndTime}
          formRole={formRole}
          role={role}
          formGroupId={formGroupId}
          setFormGroupId={setFormGroupId}
          availableGroups={groups}
          selectedWebsites={selectedWebsites}
          availableWebsites={availableWebsites}
          setFormUsername={setFormUsername}
          setFormName={setFormName}
          setFormPassword={setFormPassword}
          setFormStartTime={setFormStartTime}
          setFormEndTime={setFormEndTime}
          setFormRole={setFormRole}
          toggleWebsite={toggleWebsite}
        />
        <UserScreensDialog
          open={screensOpen}
          onClose={() => setScreensOpen(false)}
          username={selectedUsername}
        />

      </Box>
    </Box>
  );
};

export default UserManagement;
