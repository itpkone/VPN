using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace MyProxyApp.Gui.Services
{
    public sealed class ScreenshotService : IDisposable
    {
        private CancellationTokenSource? _cts;
        private Task? _loopTask;

        private static readonly string BaseUrl = AppConfig.BeProxyUrl;
        private const int IntervalCacheSeconds = 600;
        private const int DefaultIntervalSeconds = 10;
        private const double CaptureScale = 1.0;
        private const long JpegQuality = 75L;
        private const int IdleSkipSeconds = 300;  // skip capture if no input for 5 min

        // Dedup: skip upload if current frame hash matches last uploaded (per monitor).
        // Saves BE bandwidth when screen content is static (AFK, reading long docs).
        // But force upload every N minutes anyway so admin knows client is alive.
        private readonly Dictionary<int, string> _lastHashes = new();
        private DateTimeOffset _lastForcedUploadAt = DateTimeOffset.MinValue;
        private static readonly TimeSpan ForceUploadEvery = TimeSpan.FromMinutes(5);

        // Upload backoff: on consecutive failures, grow delay to avoid BE hammering.
        private int _consecutiveUploadFailures;
        private const int MaxUploadBackoffSeconds = 120;

        private static HttpClient Http => AppConfig.SharedHttp;

        private readonly object _lifecycleLock = new();

        public void Start(string username)
        {
            lock (_lifecycleLock)
            {
                if (_loopTask is { IsCompleted: false } && _cts is { IsCancellationRequested: false }) return;

                var previousLoop = _loopTask;
                var cts = new CancellationTokenSource();
                _cts = cts;
                _loopTask = Task.Run(async () =>
                {
                    try
                    {
                        // A quick reconnect must wait for the cancelled upload to finish.
                        if (previousLoop != null) await previousLoop;
                        cts.Token.ThrowIfCancellationRequested();
                        _lastHashes.Clear();
                        _lastForcedUploadAt = DateTimeOffset.MinValue;
                        _consecutiveUploadFailures = 0;
                        Logger.AppLog("[Screenshot] capture loop started");
                        await RunLoop(username, cts.Token);
                    }
                    catch (OperationCanceledException) when (cts.IsCancellationRequested) { }
                    catch (Exception ex)
                    {
                        Logger.AppLog($"[Screenshot] capture loop failed: {ex.GetType().Name}: {ex.Message}");
                    }
                    finally
                    {
                        Logger.AppLog("[Screenshot] capture loop stopped");
                        lock (_lifecycleLock)
                        {
                            if (ReferenceEquals(_cts, cts)) _cts = null;
                            cts.Dispose();
                        }
                    }
                });
            }
        }

        public void Stop()
        {
            lock (_lifecycleLock) _cts?.Cancel();
        }

        private async Task RunLoop(string username, CancellationToken token)
        {
            int cachedInterval = DefaultIntervalSeconds;
            DateTimeOffset nextIntervalRefresh = DateTimeOffset.MinValue;

            while (!token.IsCancellationRequested)
            {
                try
                {
                    if (DateTimeOffset.Now >= nextIntervalRefresh)
                    {
                        var interval = await GetIntervalAsync(token);
                        if (interval > 0) cachedInterval = interval;
                        nextIntervalRefresh = DateTimeOffset.Now.AddSeconds(IntervalCacheSeconds);
                    }

                    // Active users: capture every interval.
                    // Idle users (no input >= IdleSkipSeconds): stop the per-interval spam,
                    // but still let the 5-min keepalive through so admin can see the client
                    // is alive. Previously the whole capture sat behind the idle gate, so the
                    // forced keepalive never fired while idle -> live clients looked offline.
                    var dueForKeepalive =
                        (DateTimeOffset.Now - _lastForcedUploadAt) >= ForceUploadEvery;
                    if (GetIdleSeconds() < IdleSkipSeconds || dueForKeepalive)
                    {
                        await CaptureAndUploadAsync(username, token);
                    }
                }
                catch (OperationCanceledException) when (token.IsCancellationRequested) { break; }
                catch (Exception ex)
                {
                    Logger.AppLog($"[Screenshot] capture/upload failed; retrying: {ex.GetType().Name}: {ex.Message}");
                }

                var delay = cachedInterval + GetBackoffSeconds();
                try { await Task.Delay(TimeSpan.FromSeconds(delay), token); }
                catch (OperationCanceledException) { break; }
            }
        }

        private async Task<int> GetIntervalAsync(CancellationToken token)
        {
            try
            {
                using var resp = await Http.GetAsync($"{BaseUrl}/setting/getsetting", token);
                if (!resp.IsSuccessStatusCode) return 0;
                var json = await resp.Content.ReadAsStringAsync(token);
                var arr = JsonSerializer.Deserialize<List<SettingDto>>(json, _jsonOpts);
                return (arr is { Count: > 0 }) ? arr[0].interval : 0;
            }
            catch { return 0; }
        }

        private async Task CaptureAndUploadAsync(string username, CancellationToken token)
        {
            var stamp = DateTimeOffset.Now.ToString("yyyyMMdd_HHmmss_fff");
            var images = new List<(string FieldName, string FileName, byte[] Bytes)>();

            var forceUpload = (DateTimeOffset.Now - _lastForcedUploadAt) >= ForceUploadEvery;
            bool anyChanged = false;
            var pendingHashes = new Dictionary<int, string>();

            var monitors = GetMonitorBounds();
            for (int i = 0; i < monitors.Count; i++)
            {
                var bounds = monitors[i];
                using var full = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb);
                using (var g = Graphics.FromImage(full))
                    g.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);

                var scaledW = Math.Max(1, (int)(bounds.Width * CaptureScale));
                var scaledH = Math.Max(1, (int)(bounds.Height * CaptureScale));
                using var scaled = new Bitmap(scaledW, scaledH, PixelFormat.Format24bppRgb);
                using (var g2 = Graphics.FromImage(scaled))
                {
                    g2.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
                    g2.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                    g2.DrawImage(full, 0, 0, scaledW, scaledH);
                }

                var bytes = ToJpegBytes(scaled, JpegQuality);

                // Hash to detect unchanged screens. Use SHA1 of jpeg bytes — JPEG compression
                // already normalizes noise, so identical displays hash identically.
                var hash = System.Convert.ToHexString(
                    System.Security.Cryptography.SHA1.HashData(bytes));

                if (!forceUpload && _lastHashes.TryGetValue(i, out var prev) && prev == hash)
                {
                    continue; // unchanged, skip this monitor
                }
                anyChanged = true;
                pendingHashes[i] = hash;

                var fieldName = i == 0 ? "img" : $"img{i + 1}";
                var fileName = $"{Sanitize(username)}_{stamp}_mon{i}.jpg";
                images.Add((fieldName, fileName, bytes));
            }

            // No monitors changed and not time for forced keepalive → skip the whole upload
            if (!anyChanged && !forceUpload) return;

            using var form = new MultipartFormDataContent();
            form.Add(new StringContent(username), "username");
            form.Add(new StringContent(stamp), "stamp");

            foreach (var img in images)
            {
                var content = new ByteArrayContent(img.Bytes);
                content.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
                form.Add(content, img.FieldName, img.FileName);
            }

            try
            {
                using var uploadResp = await Http.PostAsync(
                    $"{BaseUrl}/user/upload/{Uri.EscapeDataString(username.Trim())}", form, token);

                if (uploadResp.IsSuccessStatusCode)
                {
                    if (_consecutiveUploadFailures > 0)
                        Logger.AppLog("[Screenshot] upload recovered");
                    _consecutiveUploadFailures = 0;
                    foreach (var entry in pendingHashes) _lastHashes[entry.Key] = entry.Value;
                    if (forceUpload) _lastForcedUploadAt = DateTimeOffset.Now;
                }
                else
                {
                    _consecutiveUploadFailures++;
                    _lastHashes.Clear();
                    Logger.AppLog($"[Screenshot] upload HTTP {(int)uploadResp.StatusCode}; retrying");
                }
            }
            // HttpClient timeout also throws OperationCanceledException. Only an
            // explicit Stop() is cancellation; timeouts follow the retry/backoff path.
            catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
            catch
            {
                _consecutiveUploadFailures++;
                // Reset hashes on failure so next attempt always uploads (don't dedup against
                // something that never reached the server).
                _lastHashes.Clear();
                throw;
            }
        }

        /// <summary>
        /// Extra delay to apply after recent upload failures — exponential backoff
        /// up to MaxUploadBackoffSeconds. Caller adds this on top of the normal interval.
        /// </summary>
        private int GetBackoffSeconds()
        {
            if (_consecutiveUploadFailures == 0) return 0;
            var secs = (int)Math.Min(
                MaxUploadBackoffSeconds,
                Math.Pow(2, Math.Min(_consecutiveUploadFailures, 7)));
            return secs;
        }

        // ── Win32 monitor enumeration (no WinForms dependency) ──

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT { public int Left, Top, Right, Bottom; }

        private delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdcMonitor, ref RECT lprcMonitor, IntPtr dwData);

        [DllImport("user32.dll")]
        private static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr lprcClip, MonitorEnumProc lpfnEnum, IntPtr dwData);

        [StructLayout(LayoutKind.Sequential)]
        private struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }

        [DllImport("user32.dll")]
        private static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

        private static uint GetIdleSeconds()
        {
            try
            {
                var info = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf<LASTINPUTINFO>() };
                if (!GetLastInputInfo(ref info)) return 0;
                return (uint)((Environment.TickCount - info.dwTime) / 1000);
            }
            catch { return 0; }
        }

        private static List<Rectangle> GetMonitorBounds()
        {
            var result = new List<Rectangle>();
            EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero,
                (IntPtr hMon, IntPtr hdc, ref RECT rect, IntPtr data) =>
                {
                    result.Add(new Rectangle(rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top));
                    return true;
                }, IntPtr.Zero);
            return result;
        }

        // ── Helpers ──

        private static byte[] ToJpegBytes(Bitmap bmp, long quality)
        {
            using var ms = new MemoryStream();
            var codec = Array.Find(ImageCodecInfo.GetImageEncoders(), c => c.FormatID == ImageFormat.Jpeg.Guid);
            if (codec is null) { bmp.Save(ms, ImageFormat.Jpeg); return ms.ToArray(); }
            using var p = new EncoderParameters(1);
            p.Param[0] = new EncoderParameter(Encoder.Quality, quality);
            bmp.Save(ms, codec, p);
            return ms.ToArray();
        }

        private static string Sanitize(string s)
        {
            foreach (var c in Path.GetInvalidFileNameChars()) s = s.Replace(c, '_');
            return s;
        }

        private static readonly JsonSerializerOptions _jsonOpts = new() { PropertyNameCaseInsensitive = true };

        private sealed class SettingDto { public int interval { get; set; } }

        public void Dispose()
        {
            Stop(); // The loop disposes its own CTS after in-flight work has stopped.
        }
    }
}
