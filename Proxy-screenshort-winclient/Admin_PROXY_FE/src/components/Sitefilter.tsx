import { MenuItem, Select } from "@mui/material";
import { useTranslation } from "react-i18next";

interface Website {
  _id: string;
  name: string;
}

interface Props {
  websites: Website[];
  selectedSite: string;
  onChange: (siteId: string) => void;
}

export default function SiteFilter({ websites, selectedSite, onChange }: Props) {
  const { t } = useTranslation();
  // The API scopes this list using the current account's assignments.

  return (
    <Select
      size="small"
      value={selectedSite}
      onChange={(e) => onChange(e.target.value)}
      sx={{ minWidth: 150 }}
    >
      <MenuItem value="all">{t('common.allsite')}</MenuItem>
      {websites.map((w) => (
        <MenuItem key={w._id} value={w._id}>
          {w.name}
        </MenuItem>
      ))}
    </Select>
  );
}
