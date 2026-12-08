import { pkoneWebsiteOptions } from "../utils/websiteAssignments";
import React, { useEffect, useMemo, useState } from "react";
import {
    Box,
    Button,
    IconButton,
    Pagination,
    Paper,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Typography,
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    Snackbar,
    Alert,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import GroupsIcon from "@mui/icons-material/Groups";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import VisibilityIcon from "@mui/icons-material/Visibility";
import Sidebar from "../components/Sidebar";
import { useTranslation } from "react-i18next";
import GroupFormModal from "../components/GroupFormModal";
import { createGroup, deleteGroup, getGroups, updateGroup, getUnassignedUsers } from "../service/group";
import type { Group } from "../types/group";
import { canAddGroupMember, protectedGroupKind } from "../utils/groupMembership";
import { getServers } from "../service/server";
import { getWebsites } from "../service/website";
import { getXrayHealth } from "../service/xray";
import type { Server, Website } from "../types/types"

type UserItem = {
    _id: string;
    name: string;
    username?: string;
};

const GroupManagement: React.FC = () => {
    const { t } = useTranslation();
    const role = localStorage.getItem("role");
    const isDev = role === "dev";
    const isHardware = role === "it-hardware";
    const canEdit = role === "oa" || role === "leader" || role === "manager" || isHardware || isDev;
    const [sidebarOpen, setSidebarOpen] = useState(true);

    const [groups, setGroups] = useState<Group[]>([]);
    const [servers, setServers] = useState<Server[]>([]);
    // Map serverId → "online" | "offline" | "unknown".
    // Drives which servers appear in the GroupFormModal dropdown — we don't
    // want admins to assign a group to a dead xray host. The currently-selected
    // server (when editing) is always kept visible even if offline so the
    // existing assignment doesn't disappear from the form.
    const [serverHealth, setServerHealth] = useState<Record<string, "online" | "offline" | "unknown">>({});
    const [loading, setLoading] = useState(false);

    const [page, setPage] = useState(1);
    const rowsPerPage = 10;
    const VIEW_PAGE_SIZE = 10;

    const [openViewUsers, setOpenViewUsers] = useState(false);
    const [viewGroupName, setViewGroupName] = useState("");
    const [viewUsers, setViewUsers] = useState<UserItem[]>([]);
    const [viewPage, setViewPage] = useState(1);

    const [snackOpen, setSnackOpen] = useState(false);
    const [snackMsg, setSnackMsg] = useState("");
    const [snackType, setSnackType] = useState<"success" | "error">("success");

    // Shared form state (used for both create/edit)
    const [formName, setFormName] = useState("");
    const [formStartTime, setFormStartTime] = useState(""); // "HH:mm" or ""
    const [formEndTime, setFormEndTime] = useState(""); // "HH:mm" or ""
    const [formServerId, setFormServerId] = useState<string>("");
    const [editId, setEditId] = useState<string>("");

    // ✅ Assignment state for modal
    const [unassignedUsers, setUnassignedUsers] = useState<UserItem[]>([]);
    const [assignedUsers, setAssignedUsers] = useState<UserItem[]>([]);

    // Website assignment (drives scoped-admin visibility of the group)
    const [availableWebsites, setAvailableWebsites] = useState<Website[]>([]);
    const [selectedWebsites, setSelectedWebsites] = useState<string[]>([]);

    // Modal state
    const [openCreate, setOpenCreate] = useState(false);
    const [openEdit, setOpenEdit] = useState(false);

    const fetchGroups = async () => {
        try {
            setLoading(true);
            const res = await getGroups();
            setGroups(res.data ?? []);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    const fetchServers = async () => {
        try {
            const res = await getServers();
            const list: Server[] = res.data ?? [];
            setServers(list);
            // Probe each server's xray /health in parallel. We use a short
            // timeout so an unreachable host doesn't block the form opening.
            // Status caches per-mount; admin can refresh by reloading the page.
            const status: Record<string, "online" | "offline" | "unknown"> = {};
            await Promise.all(
                list.map(async (s) => {
                    if (!s.url) { status[s._id] = "offline"; return; }
                    try {
                        const h = await getXrayHealth(s.url);
                        status[s._id] = h?.xray === "running" ? "online" : "offline";
                    } catch {
                        status[s._id] = "offline";
                    }
                })
            );
            setServerHealth(status);
        } catch (err) {
            console.error("fetchServers:", err);
            setServers([]);
        }
    }

    /**
     * Servers passed to the form modal: online ones, plus the currently-edited
     * group's server (even if offline) so we don't silently drop an existing
     * assignment when the admin opens the edit dialog.
     */
    const availableServers = useMemo(() => {
        if (!isDev) {
            return groups.flatMap((g) => g.server ? [g.server] : [])
                .filter((server, index, all) => all.findIndex((s) => s._id === server._id) === index);
        }
        return servers.filter(
            (s) => serverHealth[s._id] === "online" || s._id === formServerId
        );
    }, [servers, serverHealth, formServerId, groups, isDev]);

    const fetchUnassignedUsers = async () => {
        try {
            const res = await getUnassignedUsers();
            setUnassignedUsers(res.data ?? []);
        } catch (err) {
            console.error(err);
            setUnassignedUsers([]);
        }
    };

    const toggleWebsite = (id: string) => {
        setSelectedWebsites((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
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

    useEffect(() => {
        fetchGroups();
        if (isDev) fetchServers();
        fetchWebsites();
    }, []);

    const pageCount = Math.max(1, Math.ceil(groups.length / rowsPerPage));

    const paginatedGroups = useMemo(() => {
        const start = (page - 1) * rowsPerPage;
        return groups.slice(start, start + rowsPerPage);
    }, [groups, page]);

    const resetForm = () => {
        setFormName("");
        setFormStartTime("");
        setFormEndTime("");
        setFormServerId("");
        setEditId("");

        // ✅ reset assignment state
        setAssignedUsers([]);
        setUnassignedUsers([]);
        setSelectedWebsites([]);
    };

    const openCreateModal = async () => {
        resetForm();
        setSelectedWebsites(pkoneWebsiteOptions(availableWebsites).map(website => website._id));
        setOpenCreate(true);

        // ✅ load dropdown options
        await fetchUnassignedUsers();
    };

    const openEditModal = async (g: Group) => {
        setEditId(g._id);
        setFormName(g.name ?? "");
        setFormStartTime(g.start_time ?? "");
        setFormEndTime(g.end_time ?? "");
        setFormServerId(g.server?._id ?? "");
        setSelectedWebsites(g.websites ?? []);

        // ✅ set assigned users from group list response
        const groupUsers = (g.users ?? []).map((u) => ({
            _id: u._id,
            name: u.name,
            username: u.username,
        })) as UserItem[];
        setAssignedUsers(groupUsers);

        setOpenEdit(true);

        // ✅ load unassigned users for dropdown
        await fetchUnassignedUsers();

        // ✅ remove already assigned users from dropdown (in case API includes them)
        setUnassignedUsers((prev) => prev.filter((u) => !groupUsers.some((au) => au._id === u._id)));
    };

    const closeCreateModal = () => {
        setOpenCreate(false);
        resetForm();
    };

    const closeEditModal = () => {
        setOpenEdit(false);
        resetForm();
    };

    const openUsersModal = (g: Group) => {
        const users = (g.users ?? []).map((u: any) => ({
            _id: u._id,
            name: u.name,
            username: u.username,
        })) as UserItem[];

        setViewGroupName(g.name ?? "");
        setViewUsers(users);
        setViewPage(1);
        setOpenViewUsers(true);
    };

    const closeUsersModal = () => {
        setOpenViewUsers(false);
        setViewGroupName("");
        setViewUsers([]);
        setViewPage(1);
    };

    // ✅ now receives userIds from modal
    const handleCreate = async (userIds: string[]) => {
        if (!formName.trim()) return;
        if (!formServerId) return;

        try {
            await createGroup({
                name: formName.trim(),
                start_time: formStartTime ? formStartTime : null,
                end_time: formEndTime ? formEndTime : null,
                server: formServerId,
                userIds, // ✅ send to BE
                websiteIds: selectedWebsites,
            });

            closeCreateModal();
            fetchGroups();
        } catch (err) {
            console.error(err);
        }
    };

    // ✅ now receives userIds from modal
    const handleUpdate = async (userIds: string[]) => {
        if (!canEdit) return;
        if (!editId) return;
        if (!formName.trim()) return;

        try {
            await updateGroup(editId, role === 'oa' ? { userIds } : {
                name: formName.trim(),
                start_time: formStartTime ? formStartTime : null,
                end_time: formEndTime ? formEndTime : null,
                userIds, // ✅ send to BE
                ...(!isHardware ? { server: formServerId, websiteIds: selectedWebsites } : {}),
            });

            closeEditModal();
            fetchGroups();
        } catch (err) {
            console.error(err);
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm(t('common.confirmDelete'))) return;

        try {
            await deleteGroup(id);
            fetchGroups();
        } catch (err) {
            console.error(err);
        }
    };

    const copyGroupUsernames = async (g: Group) => {
    try {
        const list = (g.users ?? [])
        .map((u: any) => u.username)
        .filter(Boolean)
        .join("\n");

        if (!list) {
        setSnackType("error");
        setSnackMsg(t('groupManagement.noUsernamesToCopy'));
        setSnackOpen(true);
        return;
        }

        await navigator.clipboard.writeText(list);

        setSnackType("success");
        setSnackMsg(t('groupManagement.copiedUsernames'));
        setSnackOpen(true);
    } catch (err) {
        console.error(err);
        setSnackType("error");
        setSnackMsg(t('groupManagement.copyFailed'));
        setSnackOpen(true);
    }
    };

    const viewTotalPages = Math.max(1, Math.ceil(viewUsers.length / VIEW_PAGE_SIZE));
    const viewPagedUsers = useMemo(() => {
    const start = (viewPage - 1) * VIEW_PAGE_SIZE;
        return viewUsers.slice(start, start + VIEW_PAGE_SIZE);
    }, [viewUsers, viewPage]);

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
            <Typography variant="h4" mb={2}>
                    <GroupsIcon sx={{ mr: 1 }} />
                    {t('groupManagement.title')}
                </Typography>

                {isDev && (
                    <Button variant="contained" color="primary" sx={{ mb: 2 }} onClick={openCreateModal}>
                        <AddIcon sx={{ mr: 1 }} />
                        {t('groupManagement.createGroup')}
                    </Button>
                )}

                <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto" }}>
                    <Table sx={{ minWidth: 650 }}>
                        <TableHead>
                            <TableRow>
                                <TableCell>{t('groupManagement.name')}</TableCell>
                                {!isHardware && <TableCell>{t('groupManagement.server')}</TableCell>}
                                <TableCell>{t('groupManagement.startTime')}</TableCell>
                                <TableCell>{t('groupManagement.endTime')}</TableCell>
                                <TableCell>{t('groupManagement.userCounts')}</TableCell>
                                <TableCell sx={{ textAlign: "center", width: 160 }}>{t('common.actions')}</TableCell>
                            </TableRow>
                        </TableHead>

                        <TableBody>
                            {!loading && paginatedGroups.length === 0 && (
                                <TableRow>
                                    <TableCell colSpan={4} sx={{ textAlign: "center", py: 4 }}>
                                        {t('common.noData')}
                                    </TableCell>
                                </TableRow>
                            )}

                            {paginatedGroups.map((g) => (
                                <TableRow key={g._id}>
                                    <TableCell>{g.name}</TableCell>
                                    {!isHardware && <TableCell>{g.server?.name ?? "-"}</TableCell>}
                                    <TableCell>{g.start_time ?? "-"}</TableCell>
                                    <TableCell>{g.end_time ?? "-"}</TableCell>
                                    <TableCell>
                                        <Stack direction="row" spacing={1} alignItems="center">
                                            <Typography>{g.users?.length ?? 0}</Typography>

                                            <Button
                                            size="small"
                                            variant="outlined"
                                            startIcon={<VisibilityIcon />}
                                            onClick={() => openUsersModal(g)}
                                            disabled={(g.users?.length ?? 0) === 0}
                                            >
                                            {t('common.show')}
                                            </Button>
                                        </Stack>
                                    </TableCell>
                                    <TableCell sx={{ textAlign: "center" }}>
                                        <Stack direction="row" spacing={1} justifyContent="center">
                                             <IconButton color="primary" onClick={() => copyGroupUsernames(g)}>
                                                <ContentCopyIcon />
                                            </IconButton>

                                            {canEdit && (role !== 'oa' || protectedGroupKind(g)) && (
                                                <IconButton color="primary" onClick={() => openEditModal(g)}>
                                                    <EditIcon />
                                                </IconButton>
                                            )}

                                            {isDev && (
                                                <IconButton color="error" onClick={() => handleDelete(g._id)}>
                                                    <DeleteIcon />
                                                </IconButton>
                                            )}
                                        </Stack>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>

                {pageCount > 1 && (
                    <Pagination
                        count={pageCount}
                        page={page}
                        onChange={(_, value) => setPage(value)}
                        sx={{ mt: 2, alignSelf: "flex-end" }}
                    />
                )}

                {/* CREATE MODAL */}
                <GroupFormModal
                    mode="create"
                    open={openCreate}
                    onClose={closeCreateModal}
                    onSubmit={handleCreate}
                    formName={formName}
                    formStartTime={formStartTime}
                    formEndTime={formEndTime}
                    setFormName={setFormName}
                    setFormStartTime={setFormStartTime}
                    setFormEndTime={setFormEndTime}
                    unassignedUsers={unassignedUsers}
                    setUnassignedUsers={setUnassignedUsers}
                    assignedUsers={assignedUsers}
                    setAssignedUsers={setAssignedUsers}
                    serverId={formServerId}
                    setServerId={setFormServerId}
                    servers={availableServers}
                    availableWebsites={availableWebsites}
                    selectedWebsites={selectedWebsites}
                    toggleWebsite={toggleWebsite}
                />

                {/* EDIT MODAL */}
                <GroupFormModal
                    mode="edit"
                    canConfigureRouting={!isHardware && role !== 'oa'}
                    canEditDetails={role !== 'oa'}
                    canAddMembers={canAddGroupMember(role, groups.find(g => g._id === editId)) && canAddGroupMember(role, { name: formName })}
                    open={openEdit}
                    onClose={closeEditModal}
                    onSubmit={handleUpdate}
                    formName={formName}
                    formStartTime={formStartTime}
                    formEndTime={formEndTime}
                    setFormName={setFormName}
                    setFormStartTime={setFormStartTime}
                    setFormEndTime={setFormEndTime}
                    unassignedUsers={unassignedUsers}
                    setUnassignedUsers={setUnassignedUsers}
                    assignedUsers={assignedUsers}
                    setAssignedUsers={setAssignedUsers}
                    serverId={formServerId}
                    setServerId={setFormServerId}
                    servers={availableServers}
                    availableWebsites={availableWebsites}
                    selectedWebsites={selectedWebsites}
                    toggleWebsite={toggleWebsite}
                />

                {/* VIEW USERS MODAL (READ ONLY) */}
                <Dialog open={openViewUsers} onClose={closeUsersModal} fullWidth maxWidth="sm">
                    <DialogTitle>{t('groupManagement.usersInGroup')}: {viewGroupName}</DialogTitle>

                    <DialogContent>
                        <TableContainer component={Paper} sx={{ mt: 1 }}>
                        <Table size="small">
                            <TableHead>
                            <TableRow>
                                <TableCell width={80}>No.</TableCell>
                                <TableCell>{t('common.username')}</TableCell>
                                <TableCell>{t('common.name')}</TableCell>
                            </TableRow>
                            </TableHead>

                            <TableBody>
                            {viewPagedUsers.length === 0 ? (
                                <TableRow>
                                <TableCell colSpan={3} align="center">
                                    {t('common.noUsersInGroup')}
                                </TableCell>
                                </TableRow>
                            ) : (
                                viewPagedUsers.map((u, idx) => (
                                <TableRow key={u._id}>
                                    <TableCell>{(viewPage - 1) * VIEW_PAGE_SIZE + idx + 1}</TableCell>
                                    <TableCell>{u.username ?? "-"}</TableCell>
                                    <TableCell>{u.name ?? "-"}</TableCell>
                                </TableRow>
                                ))
                            )}
                            </TableBody>
                        </Table>
                        </TableContainer>

                        <Stack direction="row" justifyContent="flex-end" sx={{ mt: 2 }}>
                        <Pagination
                            count={viewTotalPages}
                            page={viewPage}
                            onChange={(_, p) => setViewPage(p)}
                            size="small"
                        />
                        </Stack>
                    </DialogContent>

                    <DialogActions>
                        <Button onClick={closeUsersModal}>{t('common.close')}</Button>
                    </DialogActions>
                </Dialog>

                <Snackbar
                    open={snackOpen}
                    autoHideDuration={2000}
                    onClose={() => setSnackOpen(false)}
                    anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                >
                    <Alert severity={snackType} onClose={() => setSnackOpen(false)} variant="filled">
                        {snackMsg}
                    </Alert>
                </Snackbar>
            </Box>
        </Box>
    );
};

export default GroupManagement;
