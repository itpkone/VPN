import UploadFileIcon from "@mui/icons-material/UploadFile";
import { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Checkbox, FormControlLabel, Paper, TextField, Typography } from "@mui/material";
import api from "../api/axios";

type Release = { version: string; minimum: string; notes: string; revision: number };


export default function ClientRelease({ platform }: { platform: "windows" | "mac" }) {
  const picker = useRef<HTMLInputElement>(null);
  const mac = platform === "mac";
  const label = mac ? "Mac" : "Windows";
  const endpoint = "/setting/" + platform;
  const [current, setCurrent] = useState<Release | null>();
  const [version, setVersion] = useState("");
  const [minimum, setMinimum] = useState("1.0");
  const [required, setRequired] = useState(false);
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    api.get(endpoint + "/current", { silentError: true }).then(({ data }) => {
      setCurrent(data.data);
      setMinimum(data.data?.minimum ?? "1.0");
    }).catch(() => setMessage("Could not load " + label + " releases. Refresh to retry."));
  }, [endpoint, label]);

  async function publish() {
    if (!file || busy || current === undefined) return;
    if (file.size > 95 * 1024 * 1024) return setMessage("Installer must be 95 MiB or smaller.");
    const expected = mac ? `PKONE_Proxy_v${version}_macOS-arm64.dmg` : `PKONE_Proxy_Setup_v${version}_win-x64.exe`;
    if (file.name !== expected) return setMessage("Choose " + expected);
    const floor = required ? version : minimum;
    if (!confirm("Publish " + label + " " + version + "? Versions below " + floor + " will require an update to connect.")) return;
    const body = new FormData();
    body.append("version", version);
    body.append("minimum", floor);
    body.append("notes", notes);
    body.append("revision", String(current?.revision ?? 0));
    body.append("installer", file);
    setBusy(true);
    setMessage("");
    try {
      const { data } = await api.post(endpoint + "/publish", body, {
        headers: { "Content-Type": "multipart/form-data" }, timeout: 600000, silentError: true,
      });
      setCurrent(data.data);
      setMinimum(floor);
      setVersion("");
      setFile(undefined);
      setRequired(false);
      setNotes("");
    } catch (error: any) {
      setMessage(error.response?.data?.message || "Could not confirm publication. Refresh to check the latest version.");
    } finally {
      setBusy(false);
    }
  }

  return <Paper sx={{ p: 2, mb: 2 }}>
    <Typography variant="h6">{label} updates</Typography>
    <Typography color="text.secondary" mb={2}>
      {current ? `Latest ${current.version} · Minimum ${current.minimum}` : current === null ? "No releases yet" : ""}
    </Typography>
    {message && <Alert severity="error">{message}</Alert>}
    <Box component="fieldset" disabled={busy || current === undefined}
      sx={{ display: "flex", gap: 2, flexWrap: "wrap", minWidth: 0, border: 0, p: 0, m: 0, alignItems: "center" }}>
      <TextField label="New version" placeholder="1.0" value={version} onChange={e => setVersion(e.target.value.trim())} />
      <TextField label="Minimum version" disabled={required} value={required ? version : minimum} onChange={e => setMinimum(e.target.value.trim())} />
      <FormControlLabel label="Require latest version" control={<Checkbox checked={required} onChange={e => setRequired(e.target.checked)} />} />
      <TextField fullWidth multiline label="Release notes" value={notes} onChange={e => setNotes(e.target.value)} />
      <Button variant="outlined" startIcon={<UploadFileIcon />} disabled={busy || current === undefined}
        onClick={() => picker.current?.click()}>
        Choose {mac ? ".dmg" : ".exe"}
      </Button>
      {file && <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{file.name}</Typography>}
      <input hidden ref={picker} key={current?.revision} type="file" accept={mac ? ".dmg" : ".exe"} aria-label={label + " installer"} onChange={e => setFile(e.target.files?.[0])} />
      <Button variant="contained" disabled={!version || !file || busy || current === undefined} onClick={publish}>
        {busy ? "Publishing…" : "Publish " + label + " update"}
      </Button>
    </Box>
  </Paper>;
}
