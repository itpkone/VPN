import { pkoneWebsiteOptions } from "../utils/websiteAssignments";
import React from "react";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, TextField,
  MenuItem, Button, Typography, FormControlLabel, Checkbox, Alert,
} from "@mui/material";
import { InputAdornment, IconButton } from "@mui/material";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { useTranslation } from "react-i18next";
import type { Group } from "../types/group";
import { canAddGroupMember } from "../utils/groupMembership";
import { canMutateTarget, creatableRoles, hasGlobalWebsiteAccess } from "../utils/roles";

interface Website {
  _id: string;
  name: string;
}

interface Props {
  accountType?: "user" | "admin";
  mode: "create" | "edit";
  open: boolean;
  onClose: () => void;
  onSubmit: () => void;
  error?: string;
  formUsername: string;
  formName: string;
  formPassword: string;
  formStartTime: string;
  formEndTime: string;
  formRole: string;
  role: string;
  formGroupId: string;
  availableGroups: Group[];
  setFormGroupId: (v: string) => void;
  selectedWebsites: string[];
  availableWebsites: Website[];
  setFormUsername: (v: string) => void;
  setFormName: (v: string) => void;
  setFormPassword: (v: string) => void;
  setFormStartTime: (v: string) => void;
  setFormEndTime: (v: string) => void;
  setFormRole: (v: string) => void;
  toggleWebsite: (id: string) => void;
}

const UserFormModal: React.FC<Props> = ({
  accountType,
  mode,
  open,
  onClose,
  onSubmit,
  error,
  formUsername,
  formName,
  formPassword,
  formRole,
  role,
  formGroupId,
  availableGroups,
  setFormGroupId,
  selectedWebsites,
  availableWebsites,
  setFormUsername,
  setFormName,
  setFormPassword,
  setFormStartTime,
  setFormEndTime,
  setFormRole,
  toggleWebsite,
}) => {
  const { t } = useTranslation();
  const [showPassword, setShowPassword] = React.useState(false);
  const roleOptions = (mode === 'edit' && (role === 'oa' || role === 'it-hardware')
    ? [formRole].filter((target) => canMutateTarget(role, target))
    : creatableRoles(role)
  ).filter((target) => !accountType || (accountType === 'user' ? target === 'user' : target !== 'user'));
  const isRoleAllowed = roleOptions.includes(formRole);

  const handleGroupChange = (groupId: string) => {
    setFormGroupId(groupId);

    const g = availableGroups.find((x) => x._id === groupId);
    if (!g) return;

    // ✅ auto set start/end time from group
    setFormStartTime(g.start_time ?? "");
    setFormEndTime(g.end_time ?? "");
  };

  return (
    <Dialog open={open} onClose={onClose}>
      <DialogTitle>
        {mode === "create" ? t('userManagement.createUser') : t('common.edit') + ' ' + t('common.name')}
      </DialogTitle>

      <DialogContent>
        {error && <Alert severity="error">{error}</Alert>}
        <TextField
          label={t('form.username')}
          required
          fullWidth
          margin="normal"
          value={formUsername}
          onChange={(e) => setFormUsername(e.target.value)}
          slotProps={{
            input: {
              readOnly: mode === "edit"
            }
          }}
        />

        <TextField
          label={t('form.name')}
          required
          fullWidth
          margin="normal"
          value={formName}
          onChange={(e) => setFormName(e.target.value)}
        />

        <TextField
          label={t('form.password')}
          required={mode === "create"}
          type={showPassword ? "text" : "password"}
          fullWidth
          margin="normal"
          value={formPassword}
          onChange={(e) => setFormPassword(e.target.value)}
          placeholder={mode === "edit" ? t('form.passwordPlaceholder') : ""}
          slotProps={{
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    onClick={() => setShowPassword((v) => !v)}
                    edge="end"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <VisibilityOff /> : <Visibility />}
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />

        <TextField
          select
          label={t('common.group')}
          fullWidth
          margin="normal"
          value={formGroupId}
          onChange={(e) => handleGroupChange(e.target.value)}
        >
          <MenuItem value="">{t('form.selectGroup')}</MenuItem>
          {availableGroups.map((g) => (
            <MenuItem key={g._id} value={g._id} disabled={!canAddGroupMember(role, g)}>
              {g.name}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          label={t('form.role')}
          fullWidth
          margin="normal"
          value={isRoleAllowed ? formRole : ''}
          onChange={(e) => { if (roleOptions.includes(e.target.value)) setFormRole(e.target.value); }}
          // OA may not regrade accounts (BE: 'OA cannot change account roles') —
          // in edit mode the role stays fixed at the target's current role.
          disabled={mode === 'edit' && (role === 'oa' || role === 'it-hardware')}
        >
          {roleOptions.map((r) => (
            <MenuItem key={r} value={r}>{t(`roles.${r}`)}</MenuItem>
          ))}
        </TextField>

        {/* Every role including OA requires websites; only dev has full access. */}
        {!hasGlobalWebsiteAccess(formRole) && (
          <>
            <Typography variant="subtitle1" sx={{ mt: 2 }}>
              {t('form.assignWebsites')} *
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
          </>
        )}
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="contained"
          color="primary"
          onClick={() => { if (isRoleAllowed) onSubmit(); }}
          disabled={!isRoleAllowed || (!hasGlobalWebsiteAccess(formRole) && selectedWebsites.length === 0)
            || (mode === "create" && (!formUsername.trim() || !formName.trim() || !formPassword.trim()))}
        >
          {mode === "create" ? t('common.create') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default UserFormModal;
