using System;
using System.Diagnostics;
using System.IO;
using System.Security.Principal;

namespace MyProxyApp.Gui.Services
{
    /// <summary>
    /// Registers Win_client to auto-launch at Windows user logon via Task Scheduler.
    ///
    /// Why Task Scheduler (not HKCU\Run):
    /// Win_client's manifest is requireAdministrator. HKCU\Run would show a UAC prompt
    /// at every login. Scheduled task with /RL HIGHEST launches elevated silently
    /// for admin users.
    ///
    /// Why this matters:
    /// If the machine power-cuts while sing-box is running, the wintun TUN adapter
    /// "OKProxy-TUN" may linger with auto_route system routes that point nowhere.
    /// Browsers / apps fail until Win_client opens and SingBoxService.CleanupStaleTun()
    /// runs. Auto-launch at logon closes that gap so internet works without the user
    /// having to open Win_client manually.
    ///
    /// Idempotent: safe to call on every startup. Uses schtasks /F to overwrite.
    /// </summary>
    public static class AutoStartService
    {
        private const string TaskName = "OKProxyAutoStart";

        /// <summary>
        /// Register (or re-register) the logon task pointing at the current exe.
        /// No-op if not running as admin (schtasks /Create with /RL HIGHEST requires it).
        /// </summary>
        public static bool EnsureRegistered()
        {
            try
            {
                if (!IsAdmin())
                {
                    LogToFile("[AutoStart] Skipped — not running as admin");
                    return false;
                }

                var exePath = Environment.ProcessPath;
                if (string.IsNullOrEmpty(exePath) || !File.Exists(exePath))
                {
                    LogToFile($"[AutoStart] Skipped — exe path not resolvable: {exePath}");
                    return false;
                }

                // If task exists and already points at this exe, skip.
                if (IsRegisteredForPath(exePath))
                {
                    return true;
                }

                var userId = WindowsIdentity.GetCurrent().Name; // DOMAIN\user
                // /SC ONLOGON  — trigger at this user's logon
                // /RU <user>   — run as this user (so HKCU is the right hive)
                // /RL HIGHEST  — elevated without UAC
                // /F           — overwrite if exists
                // /TR "..."    — command to run (exe path, quoted)
                var args =
                    $"/Create /TN \"{TaskName}\" " +
                    $"/TR \"\\\"{exePath}\\\"\" " +
                    $"/SC ONLOGON " +
                    $"/RU \"{userId}\" " +
                    $"/RL HIGHEST " +
                    $"/F";

                var exit = RunSchtasks(args, out var stdout, out var stderr);
                if (exit == 0)
                {
                    LogToFile($"[AutoStart] Registered ONLOGON task '{TaskName}' → {exePath}");
                    return true;
                }

                LogToFile($"[AutoStart] schtasks /Create failed exit={exit} out=[{stdout.Trim()}] err=[{stderr.Trim()}]");
                return false;
            }
            catch (Exception ex)
            {
                LogToFile($"[AutoStart] EnsureRegistered exception: {ex.Message}");
                return false;
            }
        }

        /// <summary>
        /// Remove the logon task. Call this if the user wants to opt out.
        /// </summary>
        public static bool Unregister()
        {
            try
            {
                if (!IsAdmin()) return false;
                var exit = RunSchtasks($"/Delete /TN \"{TaskName}\" /F", out _, out _);
                return exit == 0;
            }
            catch { return false; }
        }

        /// <summary>
        /// True if the task exists and its /TR command contains the given exe path.
        /// </summary>
        private static bool IsRegisteredForPath(string exePath)
        {
            try
            {
                var exit = RunSchtasks($"/Query /TN \"{TaskName}\" /FO LIST /V", out var stdout, out _);
                if (exit != 0) return false;
                // /V includes "Task To Run:" line. Match case-insensitive path substring.
                return stdout.IndexOf(exePath, StringComparison.OrdinalIgnoreCase) >= 0;
            }
            catch { return false; }
        }

        private static int RunSchtasks(string arguments, out string stdout, out string stderr)
        {
            stdout = "";
            stderr = "";
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = "schtasks.exe",
                    Arguments = arguments,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                };
                using var proc = Process.Start(psi);
                if (proc == null) return -1;
                stdout = proc.StandardOutput.ReadToEnd();
                stderr = proc.StandardError.ReadToEnd();
                proc.WaitForExit(10000);
                return proc.ExitCode;
            }
            catch (Exception ex)
            {
                stderr = ex.Message;
                return -1;
            }
        }

        private static bool IsAdmin()
        {
            try
            {
                using var identity = WindowsIdentity.GetCurrent();
                return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
            }
            catch { return false; }
        }

        private static void LogToFile(string line)
        {
            try
            {
                var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "OKProxy");
                Directory.CreateDirectory(dir);
                var path = Path.Combine(dir, "app.log");
                File.AppendAllText(path, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {line}{Environment.NewLine}");
            }
            catch { }
        }
    }
}
