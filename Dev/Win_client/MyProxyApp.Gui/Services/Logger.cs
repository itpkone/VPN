using System;
using System.IO;

namespace MyProxyApp.Gui.Services
{
    /// <summary>
    /// Lightweight file logger. Two streams:
    ///   AppLog     → %APPDATA%\OKProxy\app.log         (app lifecycle + watchdog)
    ///   SingBoxLog → %APPDATA%\OKProxy\sing-box.log    (raw sing-box stdout/stderr)
    ///
    /// Each file is wiped when it exceeds LogMaxBytes — no rolling backup to keep
    /// disk footprint bounded. Rotation happens opportunistically on write so
    /// long-running sessions don't silently fill the disk.
    ///
    /// All methods are fire-and-forget: any IO error is swallowed. Logging must
    /// never crash the app. All writes are synchronized per-file so concurrent
    /// writers (watchdog thread + sing-box stdout/stderr readers) don't corrupt
    /// the file or race the rotation check.
    /// </summary>
    public static class Logger
    {
        private const long LogMaxBytes = 100L * 1024 * 1024; // 100 MB per file

        private static readonly object _appLock = new();
        private static readonly object _sbLock = new();

        private static string Dir => Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "OKProxy");

        public static string AppLogPath => Path.Combine(Dir, "app.log");
        public static string SingBoxLogPath => Path.Combine(Dir, "sing-box.log");

        public static void AppLog(string line)
        {
            Write(AppLogPath, _appLock, line);
        }

        public static void SingBoxLog(string line)
        {
            Write(SingBoxLogPath, _sbLock, line);
        }

        private static void Write(string path, object gate, string line)
        {
            try
            {
                Directory.CreateDirectory(Dir);
                lock (gate)
                {
                    RotateIfLarge(path);
                    File.AppendAllText(path,
                        $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {line}{Environment.NewLine}");
                }
            }
            catch { /* never crash on log IO */ }
        }

        private static void RotateIfLarge(string path)
        {
            try
            {
                var info = new FileInfo(path);
                if (info.Exists && info.Length > LogMaxBytes)
                {
                    File.Delete(path);
                    File.WriteAllText(path,
                        $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [LogRotate] wiped (exceeded {LogMaxBytes / 1024 / 1024} MB){Environment.NewLine}");
                }
            }
            catch { /* ignore */ }
        }
    }
}
