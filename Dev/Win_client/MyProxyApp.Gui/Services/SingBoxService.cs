using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Threading;
using System.Threading.Tasks;
using MyProxyApp.Gui.Models;

namespace MyProxyApp.Gui.Services
{
    /// <summary>
    /// Manages the sing-box.exe process — L3 TUN tunnel engine.
    ///
    /// Lifecycle:
    ///   StartAsync → generate config → spawn sing-box.exe → wait for TUN interface
    ///   StopAsync  → send SIGINT (Ctrl-C) → sing-box removes TUN cleanly → kill if hung
    ///
    /// Health:
    ///   Process alive + NetworkInterface with name "OKProxy-TUN" present
    ///
    /// All paths are relative to the app's executable directory. The sing-box
    /// binary ships inside core/ alongside wintun.dll + libcronet.dll.
    /// </summary>
    public sealed class SingBoxService : IDisposable
    {
        private Process? _process;
        private string _configPath = "";
        private readonly object _lock = new();

        /// <summary>
        /// Optional network-health monitor. When set, each stderr line is
        /// also fed to it so a "no route to internet" storm can be detected.
        /// Assigned by MainWindow during construction; nullable so this
        /// service can be unit-tested / re-used without the monitor.
        /// </summary>
        public NetworkHealthMonitor? NetHealth { get; set; }

        public bool IsRunning
        {
            get
            {
                lock (_lock)
                {
                    try { return _process != null && !_process.HasExited; }
                    catch { return false; }
                }
            }
        }

        /// <summary>
        /// Start sing-box with a generated config. Throws on failure.
        /// </summary>
        public async Task StartAsync(ServerItem server, System.Collections.Generic.IEnumerable<string> selectedApps)
        {
            if (IsRunning)
                throw new InvalidOperationException("sing-box is already running");

            var normalizedApps = (selectedApps ?? Array.Empty<string>())
                .Select(app => app?.Trim() ?? string.Empty)
                .Where(app => app.Length > 0)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

            // DEV build: no "select at least one" gate. 0 apps = full tunnel
            // (SingBoxConfig sets route.final = "vless-out" when splitMode is false).

            var coreDir = GetCoreDir();
            var exePath = Path.Combine(coreDir, "sing-box.exe");
            if (!File.Exists(exePath))
                throw new FileNotFoundException($"sing-box.exe not found at {exePath}");

            // Clean up stale wintun adapter from previous crash. If sing-box
            // didn't exit gracefully, the wintun adapter stays registered and
            // a fresh start fails with "file already exists".
            RemoveStaleWintunAdapter();

            // Write config to a per-run file under core/ so sing-box can read it.
            _configPath = Path.Combine(coreDir, "sing-box-runtime.json");
            var beDomain = SingBoxConfig.ExtractBeProxyDomain(AppConfig.BeProxyUrl);
            var json = SingBoxConfig.Build(server, normalizedApps, beDomain);
            File.WriteAllText(_configPath, json);

            var psi = new ProcessStartInfo
            {
                FileName = exePath,
                // sing-box flags: run with config, disable color in logs (cleaner for parsing).
                Arguments = $"run -c \"{_configPath}\" --disable-color",
                WorkingDirectory = coreDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };

            // PATH must include core/ so sing-box finds wintun.dll + libcronet.dll next to it.
            psi.Environment["PATH"] = $"{coreDir};{psi.Environment["PATH"]}";

            string lastError = "";
            lock (_lock)
            {
                _process = new Process { StartInfo = psi, EnableRaisingEvents = true };
                _process.OutputDataReceived += (_, e) =>
                {
                    if (!string.IsNullOrEmpty(e.Data))
                    {
                        Debug.WriteLine($"[singbox] {e.Data}");
                        Logger.SingBoxLog(e.Data);
                    }
                };
                _process.ErrorDataReceived += (_, e) =>
                {
                    if (!string.IsNullOrEmpty(e.Data))
                    {
                        Debug.WriteLine($"[singbox-err] {e.Data}");
                        Logger.SingBoxLog($"[stderr] {e.Data}");
                        lastError = e.Data;
                        // v1.4.3-alpha: feed network-health monitor so a
                        // "no route to internet" storm pauses sing-box
                        // instead of triggering useless restart loops.
                        try { NetHealth?.RecordSingBoxStderr(e.Data); } catch { }
                    }
                };
                _process.Start();
                Logger.SingBoxLog($"[lifecycle] sing-box started (pid {_process.Id}) — config={_configPath}");
                _process.BeginOutputReadLine();
                _process.BeginErrorReadLine();
            }

            // Wait up to 20s for the TUN interface to come up. First-time wintun
            // creation on Windows can take a few seconds. If sing-box process
            // dies before that, surface the error early instead of waiting full
            // timeout.
            var sw = Stopwatch.StartNew();
            while (sw.Elapsed < TimeSpan.FromSeconds(20))
            {
                if (_process?.HasExited == true)
                    throw new Exception($"sing-box exited early (code {_process.ExitCode}). {lastError}");

                if (IsTunInterfaceUp())
                {
                    Debug.WriteLine($"[SingBoxService] TUN up after {sw.ElapsedMilliseconds}ms");
                    Logger.SingBoxLog($"[lifecycle] TUN up after {sw.ElapsedMilliseconds}ms");
                    return;
                }
                await Task.Delay(500);
            }

            // Timeout — kill and throw so caller can show error / retry.
            var diag = DiagnoseTunFailure(lastError);
            Logger.SingBoxLog($"[lifecycle] TUN did not come up within 20s — {diag}");
            StopInternal(timeoutMs: 3000);
            throw new Exception(diag);
        }

        /// <summary>
        /// Build a diagnostic message when TUN didn't come up. Checks common
        /// root causes (admin rights, wintun DLL missing, adapter present but
        /// misnamed).
        /// </summary>
        private string DiagnoseTunFailure(string singboxStderr)
        {
            var reasons = new System.Collections.Generic.List<string>();

            // Not elevated? Creating wintun adapter requires admin.
            try
            {
                using var id = System.Security.Principal.WindowsIdentity.GetCurrent();
                var principal = new System.Security.Principal.WindowsPrincipal(id);
                if (!principal.IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator))
                    reasons.Add("NOT RUNNING AS ADMINISTRATOR — right-click PKONE Proxy.exe → Run as administrator");
            }
            catch { }

            // wintun.dll missing?
            var wintunPath = Path.Combine(GetCoreDir(), "wintun.dll");
            if (!File.Exists(wintunPath))
                reasons.Add($"wintun.dll not found at {wintunPath}");

            // Interface present under some other name?
            try
            {
                var suspect = NetworkInterface.GetAllNetworkInterfaces()
                    .Where(ni => ni.Description.Contains("Wintun", StringComparison.OrdinalIgnoreCase)
                              || ni.Description.Contains("OKProxy", StringComparison.OrdinalIgnoreCase)
                              || ni.Name.Contains("OKProxy", StringComparison.OrdinalIgnoreCase))
                    .Select(ni => $"{ni.Name} (desc: {ni.Description}, status: {ni.OperationalStatus})")
                    .ToList();
                if (suspect.Count > 0)
                    reasons.Add($"Suspect wintun-like adapters found: {string.Join("; ", suspect)}");
            }
            catch { }

            var msg = "sing-box started but TUN interface did not come up within 20s";
            if (reasons.Count > 0) msg += "\nLikely cause: " + string.Join(" | ", reasons);
            if (!string.IsNullOrWhiteSpace(singboxStderr)) msg += "\nLast stderr: " + singboxStderr;
            return msg;
        }

        /// <summary>
        /// Graceful stop. Returns when process is dead + stale TUN cleaned up.
        /// Runs on a worker thread — safe to await from UI without blocking.
        /// Safe to call even if never started.
        /// </summary>
        public Task StopAsync() =>
            Task.Run(() => StopInternal(timeoutMs: 5000, skipAdapterCleanup: false));

        /// <summary>
        /// Fast synchronous stop for emergency/exit paths (ProcessExit, SessionEnding,
        /// OnClosed). Kills the process immediately and skips the slow pnputil
        /// adapter-cleanup step — wintun driver removes the adapter on its own when
        /// the owning process dies. Next startup's CleanupStaleTun will catch any
        /// leftover. Must be non-blocking; logoff/shutdown handlers are time-bounded.
        /// </summary>
        public void StopImmediate() => StopInternal(timeoutMs: 2000, skipAdapterCleanup: true);

        private void StopInternal(int timeoutMs, bool skipAdapterCleanup = false)
        {
            Process? p;
            lock (_lock)
            {
                p = _process;
                _process = null;
            }

            if (p == null) return;

            try
            {
                if (!p.HasExited)
                {
                    // Best effort: sing-box responds to Ctrl-C by removing its TUN
                    // cleanly. If that fails (Windows console handling quirks),
                    // fall back to Kill. wintun driver cleans up either way — it
                    // removes the interface when the owning process exits.
                    try { p.Kill(entireProcessTree: true); }
                    catch (Exception ex) { Debug.WriteLine($"[SingBoxService] Kill error: {ex.Message}"); }

                    p.WaitForExit(timeoutMs);
                    Logger.SingBoxLog($"[lifecycle] sing-box stopped (exit={(p.HasExited ? p.ExitCode.ToString() : "timeout")})");
                }
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"[SingBoxService] StopInternal error: {ex.Message}");
            }
            finally
            {
                try { p.Dispose(); } catch { }
            }

            // Clean up config file (contains secrets — uuid/server name).
            try { if (!string.IsNullOrEmpty(_configPath) && File.Exists(_configPath)) File.Delete(_configPath); }
            catch { /* ignore */ }

            // Belt-and-braces: nuke any lingering TUN adapter so the next
            // start doesn't hit "file already exists". sing-box graceful
            // shutdown usually handles this, but Kill() may leave it behind.
            // Skipped for emergency/exit paths — wintun removes the adapter
            // on process-death and next startup's CleanupStaleTun catches leftovers.
            if (!skipAdapterCleanup)
            {
                try { RemoveStaleWintunAdapter(); } catch { }
            }
        }

        /// <summary>
        /// True iff our OKProxy-TUN NetworkInterface is up.
        /// </summary>
        public static bool IsTunInterfaceUp()
        {
            try
            {
                var target = SingBoxConfig.TunInterfaceName;
                return NetworkInterface
                    .GetAllNetworkInterfaces()
                    .Any(ni =>
                        ni.OperationalStatus == OperationalStatus.Up
                        && (
                            ni.Name.Equals(target, StringComparison.OrdinalIgnoreCase)
                            || ni.Description.Equals(target, StringComparison.OrdinalIgnoreCase)
                            || ni.Description.Contains("Wintun", StringComparison.OrdinalIgnoreCase)
                        ));
            }
            catch
            {
                return false;
            }
        }

        public void Dispose()
        {
            try { StopInternal(timeoutMs: 2000, skipAdapterCleanup: true); } catch { }
        }

        private static string GetCoreDir()
        {
            var baseDir = Path.GetDirectoryName(Environment.ProcessPath ?? AppDomain.CurrentDomain.BaseDirectory) ?? AppContext.BaseDirectory;
            return Path.Combine(baseDir, "core");
        }

        /// <summary>
        /// Public entry point for App.OnStartup to nuke stale TUN adapter
        /// (and its orphaned routes) even before user clicks Connect.
        /// Covers the crash / power-cut case where the last session left
        /// a zombie wintun that blocks normal internet for all apps.
        /// </summary>
        public static void CleanupStaleTun() => RemoveStaleWintunAdapter();

        /// <summary>
        /// Remove any stale wintun PnP device left behind by a crashed sing-box.
        /// Uses pnputil /remove-device (Win10 2004+) — same mechanism WireGuard's
        /// uninstaller uses. WintunCloseAdapter alone doesn't work because it
        /// only removes adapters that THIS process created via WintunCreateAdapter;
        /// orphans owned by a dead sing-box stay registered until PnP removes them.
        /// </summary>
        private static void RemoveStaleWintunAdapter()
        {
            // Step 1: Kill any lingering sing-box.exe — PnP won't remove a device
            // that still has an owning process.
            try
            {
                foreach (var p in Process.GetProcessesByName("sing-box"))
                {
                    try { p.Kill(entireProcessTree: true); p.WaitForExit(2000); }
                    catch { }
                    finally { p.Dispose(); }
                }
            }
            catch { }

            // Step 2: pnputil-based removal. Enumerate Net-class PnP devices,
            // filter to wintun instances, and remove each by InstanceId.
            // Single PowerShell invocation handles enum + filter + remove.
            try
            {
                const string script =
                    "$ErrorActionPreference='SilentlyContinue';" +
                    "Get-PnpDevice -Class Net |" +
                    " Where-Object { $_.InstanceId -like '*WINTUN*' -or $_.HardwareID -like '*Wintun*' -or $_.FriendlyName -like '*OKProxy-TUN*' } |" +
                    " ForEach-Object { & pnputil.exe /remove-device $_.InstanceId 2>&1 | Out-String }";

                var psi = new ProcessStartInfo
                {
                    FileName = "powershell.exe",
                    Arguments = $"-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"{script}\"",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                };
                using var proc = Process.Start(psi);
                if (proc != null)
                {
                    var stdout = proc.StandardOutput.ReadToEnd();
                    var stderr = proc.StandardError.ReadToEnd();
                    proc.WaitForExit(15000);
                    if (!string.IsNullOrWhiteSpace(stdout)) Debug.WriteLine($"[SingBoxService] pnputil: {stdout.Trim()}");
                    if (!string.IsNullOrWhiteSpace(stderr)) Debug.WriteLine($"[SingBoxService] pnputil err: {stderr.Trim()}");
                }
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"[SingBoxService] pnputil exception: {ex.Message}");
            }
        }
    }
}
