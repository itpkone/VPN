import { pkoneWebsiteOptions } from "../utils/websiteAssignments";
import React from "react";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button,
  MenuItem, Typography, Checkbox, FormControlLabel, IconButton, InputAdornment,
} from "@mui/material";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { useTranslation } from "react-i18next";

interface Website {
  _id: string;
  name: string;
}

interface Props {
  mode: "create" | "edit";
  open: boolean;
  onClose: () => void;
  onSubmit: () => void;
  formUsername: string;
  formName: string;
  formPassword?: string;
  formRole: "admin" | "user";
  selectedWebsites: string[];
  availableWebsites: Website[];
  showPassword: boolean;
  setFormUsername: (v: string) => void;
  setFormName: (v: string) => void;
  setFormPassword?: (v: string) => void;
  setFormRole: (v: "admin" | "user") => void;
  toggleWebsite: (id: string) => void;
  setShowPassword: (v: boolean) => void;
  role: "admin" | "user";
}

const AdminFormModal: React.FC<Props> = ({
  mode,
  open,
  onClose,
  onSubmit,
  formUsername,
  formName,
  formPassword,
  formRole,
  selectedWebsites,
  availableWebsites,
  showPassword,
  setFormUsername,
  setFormName,
  setFormPassword,
  setFormRole,
  toggleWebsite,
  setShowPassword,
  role,
}) => {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onClose={onClose}>
      <DialogTitle>
        {mode === "create" ? t('adminManagement.createAdmin') : t('common.edit') + ' ' + t('common.name')}
      </DialogTitle>

      <DialogContent>
        <TextField
          label={t('form.username')}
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
          fullWidth
          margin="normal"
          value={formName}
          onChange={(e) => setFormName(e.target.value)}
        />

        {mode === "create" && setFormPassword && (
          <TextField
            label={t('form.password')}
            fullWidth
            margin="normal"
            value={formPassword}
            onChange={(e) => setFormPassword(e.target.value)}
            type={showPassword ? "text" : "password"}
            slotProps={{
                input: {
                  type: showPassword ? "text" : "password",
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        edge="end"
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        {showPassword ? <VisibilityOff /> : <Visibility />}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
          />
        )}

        <TextField
          select
          label={t('form.role')}
          fullWidth
          margin="normal"
          value={formRole}
          onChange={(e) => setFormRole(e.target.value as "admin" | "user")}
        >
          {role === "admin" && <MenuItem value="admin">Admin</MenuItem>}
          <MenuItem value="user">User</MenuItem>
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
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" color="primary" onClick={onSubmit}>
          {mode === "create" ? t('common.create') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default AdminFormModal;