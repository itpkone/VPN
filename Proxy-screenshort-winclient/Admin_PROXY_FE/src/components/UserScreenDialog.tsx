import { useEffect, useMemo, useState } from "react";
import {
  Box, Dialog, DialogTitle, DialogContent, IconButton, ToggleButton,
  ToggleButtonGroup, Typography, Pagination, Paper, Table, TableBody, TableCell, TextField, Button,
  TableContainer, TableHead, TableRow, Tooltip, Select, FormControl, MenuItem, type SelectChangeEvent,
} from "@mui/material";
import ImageGallery from "react-image-gallery";
import "react-image-gallery/styles/image-gallery.css";
import CloseIcon from "@mui/icons-material/Close";
import ViewListIcon from "@mui/icons-material/ViewList";
import GridViewIcon from "@mui/icons-material/GridView";
import { getScreenByName } from "../service/staff";
import type { GetScreensResponse, ScreenFile } from "../types/types";
import { getBangkokDateString } from "../utils/time";
import { useTranslation } from "react-i18next";
type ScreenImage = { url?: string; error?: boolean };

type ViewMode = "list" | "grid";

type Props = {
  open: boolean;
  onClose: () => void;
  username: string | null;
};

type ScreenLimit = 50 | 100;

function formatTimeHHmm(createdAt?: string | null, timeZone: string = "Asia/Bangkok") {
  if (!createdAt) return "";
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return "";

  return new Intl.DateTimeFormat("en-GB", {
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone,
  }).format(d);
}

function getFileNameFromUrl(url: string) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/");
    return parts[parts.length - 1] || url;
  } catch {
    const parts = url.split("/");
    return parts[parts.length - 1] || url;
  }
}

function buildDisplayName(fileUrl: string, createdAt?: string | null) {
  const t = formatTimeHHmm(createdAt, "Asia/Bangkok");
  const name = getFileNameFromUrl(fileUrl);
  return t || name;
}

export default function UserScreensDialog({ open, onClose, username }: Props) {
  const { t } = useTranslation();
  const today = getBangkokDateString();
  const defaultStartDate = `${today}T00:00:00`;
  const defaultEndDate = `${today}T23:59:59`;

  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<ScreenLimit>(50);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ key: string; data: GetScreensResponse } | null>(null);
  const [imageState, setImageState] = useState<{ key: string; images: Record<string, ScreenImage> } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState(() => localStorage.getItem("token"));

  const [galleryOpen, setGalleryOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const [startDate, setStartDate] = useState<string>(defaultStartDate);
  const [endDate, setEndDate] = useState<string>(defaultEndDate);

  const [appliedStartDate, setAppliedStartDate] = useState<string | null>(defaultStartDate);
  const [appliedEndDate, setAppliedEndDate] = useState<string | null>(defaultEndDate);

  const requestKey = JSON.stringify([open, username, page, limit, appliedStartDate, appliedEndDate, sessionToken]);
  const sessionValid = !!sessionToken && sessionToken === localStorage.getItem("token");
  const data = open && sessionValid && result?.key === requestKey ? result.data : null;
  const images = data && imageState?.key === requestKey ? imageState.images : {};
  const pagination = data?.pagination;

  const flattened = useMemo(() => {
    const rows: Array<{ itemId: string; username: string; file: ScreenFile; createdAt?: string }> = [];
    for (const it of data?.data ?? []) {
      for (const f of it.files || []) {
        rows.push({ itemId: it._id, username: it.username, file: f, createdAt: it.createdAt });
      }
    }
    return rows;
  }, [data]);

  const handleLimitChange = (e: SelectChangeEvent) => {
    const next = Number(e.target.value) as ScreenLimit;
    setLimit(next);
    setPage(1);
  };

  const normalizeDateTime = (v: string) => {
    if (!v) return null;
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00` : v;
  };

  useEffect(() => {
    if (!open) return;
    setPage(1);
    setResult(null);
    setViewMode("grid");
    setStartDate(defaultStartDate);
    setEndDate(defaultEndDate);
    setAppliedStartDate(defaultStartDate);
    setAppliedEndDate(defaultEndDate);
  }, [open, username, defaultStartDate, defaultEndDate]);

  useEffect(() => {
    const syncSession = () => setSessionToken(localStorage.getItem("token"));
    window.addEventListener("storage", syncSession);
    window.addEventListener("focus", syncSession);
    return () => {
      window.removeEventListener("storage", syncSession);
      window.removeEventListener("focus", syncSession);
    };
  }, []);

  useEffect(() => {
    setGalleryOpen(false);
    setResult(null);
    setImageState(null);
    setLoadError(null);
    setLoading(false);
    if (!open || !username || !sessionToken || !appliedStartDate || !appliedEndDate) return;
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && localStorage.getItem("token") === sessionToken;
    setLoading(true);
    void getScreenByName(username, { page, limit, startDate: appliedStartDate, endDate: appliedEndDate }, controller.signal)
      .then(response => {
        if (!isCurrent()) return;
        setResult({ key: requestKey, data: response });
        // R2 is public: the browser loads images directly, without Admin API credentials.
        const paths = response.data.flatMap(item => item.files.flatMap(file => [file.thumbnail, file.file]));
        setImageState({ key: requestKey, images: Object.fromEntries(paths.map(path => [path, { url: path }])) });
      })
      .catch(() => { if (isCurrent()) setLoadError(requestKey); })
      .finally(() => { if (isCurrent()) setLoading(false); });
    return () => {
      controller.abort();
    };
  }, [open, username, page, limit, appliedStartDate, appliedEndDate, sessionToken, requestKey]);

  const galleryItems = flattened.map((row) => ({
      original: images[row.file.file]?.url ?? "",
      thumbnail: images[row.file.thumbnail]?.url ?? "",
      description: buildDisplayName(row.file.file, row.createdAt),
      renderItem: () => images[row.file.file]?.url
        ? <Box component="img" src={images[row.file.file].url} alt={buildDisplayName(row.file.file, row.createdAt)} sx={{ width: "100%", height: "90vh", objectFit: "contain" }} />
        : imagePlaceholder(row.file),
      renderThumbInner: () => images[row.file.thumbnail]?.url
        ? <Box component="img" src={images[row.file.thumbnail].url} alt={buildDisplayName(row.file.file, row.createdAt)} sx={{ width: "100%" }} />
        : imagePlaceholder(row.file),
    }));

  const openGallery = (file: ScreenFile) => {
    const index = flattened.findIndex(row => row.file === file);
    if (index < 0) return;
    setActiveIndex(index);
    setGalleryOpen(true);
  };

  const imagePlaceholder = (file: ScreenFile) => (
    <Typography role="status" variant="caption" sx={{ p: 1, display: "block" }}>
      {images[file.thumbnail]?.error || images[file.file]?.error ? "Image unavailable" : "Loading..."}
    </Typography>
  );

  const applyFilter = () => {
    const s = normalizeDateTime(startDate);
    const e = normalizeDateTime(endDate);
    setAppliedStartDate(s ?? defaultStartDate);
    setAppliedEndDate(e ?? defaultEndDate);
    setPage(1);
  };

  const clearFilter = () => {
    setStartDate(defaultStartDate);
    setEndDate(defaultEndDate);
    setAppliedStartDate(defaultStartDate);
    setAppliedEndDate(defaultEndDate);
    setPage(1);
  };

  const total = pagination?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = total === 0 ? 0 : Math.min(page * limit, total);

  return (
    <>
      <Dialog open={open} onClose={onClose} fullWidth maxWidth="lg">
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 2, minWidth: 0 }}>
            <Typography variant="h6" sx={{ whiteSpace: "nowrap" }}>
              {t('screenshot.screenOf')}: {username ?? "-"}
            </Typography>
            <ToggleButtonGroup size="small" exclusive value={viewMode} onChange={(_, v) => v && setViewMode(v)}>
              <ToggleButton value="grid"><GridViewIcon fontSize="small" /></ToggleButton>
              <ToggleButton value="list"><ViewListIcon fontSize="small" /></ToggleButton>
            </ToggleButtonGroup>
          </Box>

          <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <TextField
              size="small"
              type="datetime-local"
              label={t('screenshot.startDate')}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              sx={{ width: 240 }}
              slotProps={{ input: { inputProps: { step: 1 } }, inputLabel: { shrink: true } }}
            />
            <TextField
              size="small"
              type="datetime-local"
              label={t('screenshot.endDate')}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              sx={{ width: 240 }}
              slotProps={{ input: { inputProps: { step: 1 } }, inputLabel: { shrink: true } }}
            />
            <Button size="medium" variant="contained" onClick={applyFilter}>{t('screenshot.apply')}</Button>
            <Button size="medium" variant="outlined" onClick={clearFilter}>{t('screenshot.clear')}</Button>
            <IconButton onClick={onClose}><CloseIcon /></IconButton>
          </Box>
        </DialogTitle>

        <DialogContent dividers sx={{ minHeight: 520 }}>
          {loading && (
            <Box sx={{ py: 6, textAlign: "center" }}>
              <Typography>Loading...</Typography>
            </Box>
          )}

          {loadError === requestKey && <Typography role="alert">Unable to load screenshots.</Typography>}

          {!loading && loadError !== requestKey && flattened.length === 0 && (
            <Box sx={{ py: 6, textAlign: "center" }}>
              <Typography>{t('common.noData')}</Typography>
            </Box>
          )}

          {!loading && flattened.length > 0 && (
            <>
              {viewMode === "list" && (
                <TableContainer component={Paper} sx={{ width: "100%", overflowX: "auto" }}>
                  <Table sx={{ minWidth: 900 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ width: 140, py: 1 }}>{t('screenshot.preview')}</TableCell>
                        <TableCell sx={{ width: 200, py: 1 }}>{t('common.name')}</TableCell>
                        <TableCell sx={{ width: 120, py: 1 }}>{t('screenshot.type')}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {flattened.map((row, idx) => {
                        const name = buildDisplayName(row.file.file, row.createdAt);
                        const file = row.file.file;
                        const ext = file.includes(".") ? file.split(".").pop()?.toUpperCase() : "-";
                        return (
                          <TableRow key={`${row.itemId}-${idx}`} hover sx={{ "& td": { py: 0.75 } }}>
                            <TableCell sx={{ width: 140 }}>
                              <Tooltip title="Open">
                                {images[row.file.thumbnail]?.url ? (
                                <Box
                                  component="img"
                                  src={images[row.file.thumbnail].url}
                                  alt={name}
                                  loading="lazy"
                                  onClick={() => openGallery(row.file)}
                                  sx={{ width: 80, height: 44, objectFit: "cover", cursor: "pointer", borderRadius: 1, display: "block" }}
                                />
                                ) : imagePlaceholder(row.file)}
                              </Tooltip>
                            </TableCell>
                            <TableCell sx={{ width: 200, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</TableCell>
                            <TableCell sx={{ width: 120, whiteSpace: "nowrap" }}>{ext ?? "-"}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}

              {viewMode === "grid" && (
                <Box sx={{ width: "100%" }}>
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(3, 1fr)", md: "repeat(4, 1fr)" }, gap: 1.5 }}>
                    {flattened.map((row, idx) => {
                      const title = buildDisplayName(row.file.file, row.createdAt);
                      return (
                        <Box
                          key={`${row.itemId}-${idx}`}
                          onClick={() => openGallery(row.file)}
                          sx={{ position: "relative", borderRadius: 2, overflow: "hidden", cursor: "pointer", height: 160, border: "1px solid rgba(255,255,255,0.10)" }}
                        >
                          {images[row.file.thumbnail]?.url
                            ? <Box component="img" src={images[row.file.thumbnail].url} alt={title} loading="lazy" sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                            : imagePlaceholder(row.file)}
                          <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, p: 1, background: "linear-gradient(to top, rgba(0,0,0,0.75), rgba(0,0,0,0))" }}>
                            <Typography variant="body2" sx={{ color: "#fff", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {title}
                            </Typography>
                          </Box>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>
              )}

              {(pagination && (pagination.totalPages > 1 || pagination.total > 0)) && (
                <Box sx={{ mt: 2, display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 2, flexWrap: "wrap", width: "100%" }}>
                  <Typography sx={{ fontWeight: 600 }}>
                    {t('screenshot.results')}: {from} - {to} {t('common.of')} {total}
                  </Typography>
                  <FormControl size="small">
                    <Select value={String(limit)} onChange={handleLimitChange}>
                      <MenuItem value={50}>50</MenuItem>
                      <MenuItem value={100}>100</MenuItem>
                    </Select>
                  </FormControl>
                  {pagination.totalPages > 1 && (
                    <Pagination count={Math.max(1, pagination.totalPages)} page={page} onChange={(_, v) => setPage(v)} />
                  )}
                </Box>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={open && !!data && galleryOpen && galleryItems.length > 0} onClose={() => setGalleryOpen(false)} fullScreen>
        <DialogContent sx={{ p: 0, backgroundColor: "#e6e3e3b9", height: "100vh", overflow: "hidden", position: "relative" }}>
          <Box sx={{ position: "absolute", top: 36, right: 8, zIndex: 20, display: "flex", gap: 1, alignItems: "center", backgroundColor: "rgba(212, 71, 71, 0.34)", borderRadius: 2, px: 0.5, py: 0.5, backdropFilter: "blur(6px)" }}>
            <IconButton onClick={() => setGalleryOpen(false)} size="small" sx={{ color: "#fff" }}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
          <ImageGallery
            items={galleryItems}
            startIndex={activeIndex}
            showPlayButton={false}
            showFullscreenButton={true}
            showBullets={false}
            showIndex={true}
            thumbnailPosition="left"
            onSlide={(i: number) => setActiveIndex(i)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
