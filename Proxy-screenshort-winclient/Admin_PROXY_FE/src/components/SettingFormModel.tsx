import React from "react";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { isValidInterval } from "../utils/settings";

interface Props {
  open: boolean;
  onClose: () => void;
  onSubmit: () => void;
  formInterval: number;
  setFormInterval: (v: number) => void;
}

const SettingFormModal: React.FC<Props> = ({
  open,
  onClose,
  onSubmit,
  formInterval,
  setFormInterval,
}) => {
  const { t } = useTranslation();
  const validInterval = isValidInterval(formInterval);

  return (
    <Dialog open={open} onClose={onClose} sx={{ minWidth: "800px" }}>
      <DialogTitle>
        {t('settingManagement.editSetting')}
      </DialogTitle>
      <DialogContent>
        <TextField
          label={t('settingManagement.interval')}
          type="number"
          slotProps={{ htmlInput: { min: 1, max: 86400, step: 1 } }}
          error={!validInterval}
          helperText={!validInterval ? "Enter a whole number from 1 to 86400 seconds." : undefined}
          fullWidth
          margin="normal"
          value={formInterval}
          onChange={(e) => setFormInterval(e.target.value === "" ? 0 : Number(e.target.value))}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" color="primary" onClick={onSubmit} disabled={!validInterval}>
          {t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default SettingFormModal;
