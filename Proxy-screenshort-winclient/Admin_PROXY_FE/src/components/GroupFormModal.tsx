import { pkoneWebsiteOptions } from "../utils/websiteAssignments";
import React, { useMemo, useState } from "react";
import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    TextField,
    Button,
    Table,
    TableHead,
    TableRow,
    TableCell,
    TableBody,
    TableContainer,
    Paper,
    IconButton,
    Pagination,
    Stack,
    Autocomplete,
    MenuItem,
    Typography,
    FormControlLabel,
    Checkbox,
} from "@mui/material";
import DeleteIcon from "@mui/icons-material/Delete";
import { useTranslation } from "react-i18next";

import { LocalizationProvider, TimePicker } from "@mui/x-date-pickers";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import dayjs from "dayjs";

type UserItem = {
    _id: string;
    name: string;
    username?: string;
};

type ServerItem = {
    _id: string;
    name: string;
}

type WebsiteItem = {
    _id: string;
    name: string;
}

interface Props {
    canConfigureRouting?: boolean;
    canAddMembers?: boolean;
    canEditDetails?: boolean;
    mode: "create" | "edit";
    open: boolean;
    onClose: () => void;
    onSubmit: (userIds: string[]) => void;

    formName: string;
    formStartTime: string;
    formEndTime: string;

    setFormName: (v: string) => void;
    setFormStartTime: (v: string) => void;
    setFormEndTime: (v: string) => void;

    unassignedUsers: UserItem[];
    setUnassignedUsers: (users: UserItem[]) => void;

    assignedUsers: UserItem[];
    setAssignedUsers: (users: UserItem[]) => void;

    serverId: string;
    setServerId: (v: string) => void;
    servers: ServerItem[];

    availableWebsites: WebsiteItem[];
    selectedWebsites: string[];
    toggleWebsite: (id: string) => void;
}

const PAGE_SIZE = 5;

const GroupFormModal: React.FC<Props> = ({
    canConfigureRouting = true,
    canAddMembers = true,
    canEditDetails = true,
    mode,
    open,
    onClose,
    onSubmit,

    formName,
    formStartTime,
    formEndTime,
    setFormName,
    setFormStartTime,
    setFormEndTime,

    unassignedUsers,
    setUnassignedUsers,
    assignedUsers,
    setAssignedUsers,

    serverId,
    setServerId,
    servers,
    availableWebsites,
    selectedWebsites,
    toggleWebsite,
}) => {
    const { t } = useTranslation();
    const [page, setPage] = useState(1);

    // selected option + search text
    const [selectedUser, setSelectedUser] = useState<UserItem | null>(null);
    const [searchText, setSearchText] = useState("");

    const totalPages = Math.max(1, Math.ceil(assignedUsers.length / PAGE_SIZE));

    const pagedAssigned = useMemo(() => {
        const start = (page - 1) * PAGE_SIZE;
        return assignedUsers.slice(start, start + PAGE_SIZE);
    }, [assignedUsers, page]);

    const handleAddUser = (user: UserItem | null) => {
        if (!canAddMembers || !user) return;
        if (assignedUsers.some((u) => u._id === user._id)) return;

        setAssignedUsers([...assignedUsers, user]);
        setUnassignedUsers(unassignedUsers.filter((u) => u._id !== user._id));

        // ✅ clear selection + clear search box
        setSelectedUser(null);
        setSearchText("");

        // jump to last page so user can see newly added
        const nextTotal = assignedUsers.length + 1;
        setPage(Math.ceil(nextTotal / PAGE_SIZE));
    };

    const handleRemoveUser = (userId: string) => {
        const removed = assignedUsers.find((u) => u._id === userId);
        if (!removed) return;

        const nextAssigned = assignedUsers.filter((u) => u._id !== userId);
        setAssignedUsers(nextAssigned);

        if (!unassignedUsers.some((u) => u._id === removed._id)) {
            setUnassignedUsers([...unassignedUsers, removed]);
        }

        const nextPages = Math.max(1, Math.ceil(nextAssigned.length / PAGE_SIZE));
        if (page > nextPages) setPage(nextPages);
    };

    const handleSubmit = () => {
        const userIds = assignedUsers.map((u) => u._id);
        onSubmit(userIds);
    };

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
            <DialogTitle>{mode === "create" ? t('groupManagement.createGroup') : t('common.edit') + ' Group'}</DialogTitle>

            <DialogContent>
                <TextField
                    label={t('groupManagement.name')}
                    disabled={!canEditDetails}
                    fullWidth
                    margin="normal"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                />

                {canConfigureRouting && <>
                <TextField
                    select
                    label={t('groupManagement.server')}
                    fullWidth
                    margin="normal"
                    value={serverId}
                    onChange={(e) => setServerId(e.target.value)}
                >
                    <MenuItem value="">{t('form.selectServer')}</MenuItem>
                    {servers.map((s) => (
                        <MenuItem key={s._id} value={s._id}>
                            {s.name}
                        </MenuItem>
                    ))}
                </TextField>

                <Typography variant="subtitle1" sx={{ mt: 2 }}>
                    {t('form.assignWebsites')}
                </Typography>
                {pkoneWebsiteOptions(availableWebsites).map((w) => (
                    <FormControlLabel
                        key={w._id}
                        control={
                            <Checkbox
                                checked={selectedWebsites.includes(w._id)}
                                onChange={() => toggleWebsite(w._id)}
                            />
                        }
                        label={w.name}
                    />
                ))}
                </>}

                <LocalizationProvider dateAdapter={AdapterDayjs}>
                    <TimePicker
                        label={t('form.startTime')}
                        disabled={!canEditDetails}
                        ampm={false}
                        value={formStartTime ? dayjs(formStartTime, "HH:mm") : null}
                        onChange={(value) => setFormStartTime(value ? value.format("HH:mm") : "")}
                        slotProps={{ textField: { fullWidth: true, margin: "normal" } }}
                    />

                    <TimePicker
                        label={t('form.endTime')}
                        disabled={!canEditDetails}
                        ampm={false}
                        value={formEndTime ? dayjs(formEndTime, "HH:mm") : null}
                        onChange={(value) => setFormEndTime(value ? value.format("HH:mm") : "")}
                        slotProps={{ textField: { fullWidth: true, margin: "normal" } }}
                    />
                </LocalizationProvider>

                {/* ✅ Unassigned dropdown: show NAME, and clear search text after select */}
                <Autocomplete
                    disabled={!canAddMembers}
                    options={unassignedUsers}
                    value={selectedUser}
                    inputValue={searchText}
                    onInputChange={(_, v) => setSearchText(v)}
                    onChange={(_, v) => handleAddUser(v)}
                    getOptionLabel={(u) => u?.username ?? ""}   // ✅ show name
                    isOptionEqualToValue={(opt, val) => opt._id === val._id}
                    renderInput={(params) => (
                        <TextField {...params} label={t('form.assignUsers')} margin="normal" fullWidth />
                    )}
                />

                <TableContainer component={Paper} sx={{ mt: 2 }}>
                    <Table size="small">
                        <TableHead>
                            <TableRow>
                                <TableCell width={80}>{t('blacklistManagement.no')}</TableCell>
                                <TableCell>{t('common.name')}</TableCell>
                                <TableCell width={100} align="right">{t('common.actions')}</TableCell>
                            </TableRow>
                        </TableHead>

                        <TableBody>
                            {pagedAssigned.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={3} align="center">
                                        {t('common.noUsersInGroup')}
                                    </TableCell>
                                </TableRow>
                            ) : (
                                pagedAssigned.map((u, idx) => (
                                    <TableRow key={u._id}>
                                        <TableCell>{(page - 1) * PAGE_SIZE + idx + 1}</TableCell>
                                        <TableCell>{u.username}</TableCell>
                                        <TableCell align="right">
                                            <IconButton onClick={() => handleRemoveUser(u._id)} size="small">
                                                <DeleteIcon fontSize="small" />
                                            </IconButton>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </TableContainer>

                <Stack direction="row" justifyContent="flex-end" sx={{ mt: 2 }}>
                    <Pagination
                        count={totalPages}
                        page={page}
                        onChange={(_, p) => setPage(p)}
                        size="small"
                    />
                </Stack>
            </DialogContent>

            <DialogActions>
                <Button onClick={onClose}>{t('common.cancel')}</Button>
                <Button variant="contained" color="primary" onClick={handleSubmit}>
                    {mode === "create" ? t('common.create') : t('common.save')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default GroupFormModal;
