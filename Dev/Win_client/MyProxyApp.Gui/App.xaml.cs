using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using MyProxyApp.Gui.Services;

namespace MyProxyApp.Gui;

/// <summary>
/// Interaction logic for App.xaml
/// </summary>
public partial class App : Application
{
    // Emergency engine teardown — set by MainWindow so shutdown/logoff
    // can stop sing-box and clean up TUN even when X wasn't pressed.
    public static Action? EmergencyStop;

    // Win32: catch console close / logoff / shutdown
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetConsoleCtrlHandler(ConsoleCtrlDelegate handler, bool add);
    private delegate bool ConsoleCtrlDelegate(int ctrlType);
    private static ConsoleCtrlDelegate? _ctrlHandler;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        // Rotate app.log if it grew beyond threshold. Runs once at startup,
        // keeps 1 compressed-ish backup (app.log.old) so recent-session errors
        // are still available for support cases.
        try
        {
            RotateLogIfLarge();
        }
        catch { /* non-fatal */ }

        // One-time migration: remove legacy OKProxyJanitorLogon Task Scheduler
        // task from users upgrading from the Xray HTTP-proxy era. Sing-box TUN
        // mode does not use Windows system proxy registry, so the janitor is
        // unnecessary — delete it so it stops running no-ops at every logon.
        try
        {
            RemoveLegacyJanitorTask();
        }
        catch (Exception ex)
        {
            LogToFile($"[App] Legacy janitor cleanup failed: {ex.Message}");
        }

        // Sing-box TUN mode cleanup: if Win_client crashed or PC power-cut
        // mid-session, the wintun adapter "OKProxy-TUN" + its system routes
        // may linger. Remove any stale adapter so the machine has working
        // internet even before user clicks Connect.
        //
        // IMPORTANT: CleanupStaleTun spawns PowerShell + pnputil which can
        // take 3–15s on cold-start. Running it synchronously here would make
        // the UI invisible for that long (user thinks the app is dead).
        // Fire-and-forget on a worker thread — the worst case is the user
        // clicks Connect before cleanup finishes, and SingBoxService.StartAsync
        // runs RemoveStaleWintunAdapter again anyway (idempotent).
        _ = Task.Run(() =>
        {
            try
            {
                MyProxyApp.Gui.Services.SingBoxService.CleanupStaleTun();
            }
            catch (Exception ex)
            {
                LogToFile($"[App] SingBox stale cleanup failed: {ex.Message}");
            }
        });

        // Catch crash
        AppDomain.CurrentDomain.UnhandledException += (s, args) =>
        {
            GracefulShutdown("UnhandledException");
        };

        TaskScheduler.UnobservedTaskException += (s, args) =>
        {
            LogToFile($"[App] UnobservedTaskException: {args.Exception?.GetBaseException().Message}");
            args.SetObserved();
        };

        AppDomain.CurrentDomain.ProcessExit += (s, args) =>
        {
            GracefulShutdown("ProcessExit");
        };

        _ctrlHandler = new ConsoleCtrlDelegate(ctrlType =>
        {
            GracefulShutdown($"ConsoleCtrl:{ctrlType}");
            return true;
        });
        SetConsoleCtrlHandler(_ctrlHandler, true);

        SessionEnding += (s, args) =>
        {
            GracefulShutdown($"SessionEnding:{args.ReasonSessionEnding}");
        };

        // Show UI
        var mainWindow = new MainWindow();
        mainWindow.Show();
    }

    // Remove the legacy OKProxyJanitorLogon Task Scheduler task left behind
    // by old versions. Idempotent — if the task doesn't exist, schtasks /Delete
    // returns non-zero, which we swallow. Marker file prevents re-running
    // after the first success.
    private static void RemoveLegacyJanitorTask()
    {
        var markerDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "OKProxy");
        var marker = Path.Combine(markerDir, "janitor-removed.done");
        if (File.Exists(marker)) return;

        try
        {
            var psi = new System.Diagnostics.ProcessStartInfo
            {
                FileName = "schtasks.exe",
                Arguments = "/Delete /TN OKProxyJanitorLogon /F",
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            using var p = System.Diagnostics.Process.Start(psi);
            p?.WaitForExit(5000);
            LogToFile($"[App] Legacy janitor task removal exit={p?.ExitCode}");
        }
        catch (Exception ex)
        {
            LogToFile($"[App] schtasks /Delete error: {ex.Message}");
        }

        try
        {
            Directory.CreateDirectory(markerDir);
            File.WriteAllText(marker, DateTime.UtcNow.ToString("o"));
        }
        catch { }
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

    // Wipe app.log if it exceeds 100 MB — no backup kept.
    // Must match Services/Logger.cs LogMaxBytes so startup rotation and runtime
    // rotation agree on the cap (otherwise startup would wipe ~every launch).
    private const long LogMaxBytes = 100L * 1024 * 1024; // 100 MB
    private static void RotateLogIfLarge()
    {
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "OKProxy");
        if (!Directory.Exists(dir)) return;

        foreach (var name in new[] { "app.log", "janitor.log" })
        {
            var path = Path.Combine(dir, name);
            try
            {
                var info = new FileInfo(path);
                if (info.Exists && info.Length > LogMaxBytes)
                {
                    // Delete and restart fresh — no backup
                    File.Delete(path);
                    File.WriteAllText(path, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [LogRotate] wiped (exceeded {LogMaxBytes / 1024 / 1024} MB){Environment.NewLine}");
                }
            }
            catch { /* ignore */ }
        }

        // Also purge any stale .old files from previous versions
        try
        {
            foreach (var f in Directory.GetFiles(dir, "*.old"))
                File.Delete(f);
        }
        catch { }
    }

    protected override void OnExit(ExitEventArgs e)
    {
        GracefulShutdown("OnExit");
        base.OnExit(e);
    }

    private static int _shutdownDone = 0;

    private static void GracefulShutdown(string reason)
    {
        if (Interlocked.Exchange(ref _shutdownDone, 1) == 1) return;

        System.Diagnostics.Debug.WriteLine($"[App] GracefulShutdown: {reason}");

        try
        {
            // Stop sing-box + clean TUN so the user's internet keeps working
            // after we exit (whether exit was clean, logoff, shutdown, or crash).
            EmergencyStop?.Invoke();
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[App] EmergencyStop error: {ex.Message}");
        }
    }
}
