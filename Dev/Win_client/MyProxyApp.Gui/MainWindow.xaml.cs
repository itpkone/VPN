using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using MyProxyApp.Gui.Models;
using MyProxyApp.Gui.Services;

namespace MyProxyApp.Gui
{
    public partial class MainWindow : Window
    {
        private bool _isRunning;
        private readonly ApiService _apiService;

        // Timer for connection time
        private DispatcherTimer? _connectionTimer;
        private DateTime _connectionStartTime;

        // Speed monitoring
        private DispatcherTimer? _speedTimer;
        private long _lastBytesReceived;
        private long _lastBytesSent;
        private DateTime _lastSpeedSampleAt;

        // Cached physical-NIC list — rebuilt only when Windows fires
        // NetworkAddressChanged. Avoids a 5–15 ms `GetAllNetworkInterfaces()` +
        // string-match filter scan on the UI thread every second. Marked stale
        // via a flag rather than rebuilding inside the event callback because
        // the event fires on a thread-pool thread and NIC-enumeration is cheap
        // to re-run lazily on the next tick.
        private System.Collections.Generic.List<NetworkInterface>? _physicalNics;
        private volatile bool _physicalNicsStale = true;

        // Serializes Start / Stop / Recover operations. Without this, a watchdog
        // recover-restart can race against the user clicking Disconnect and leave
        // sing-box running after the user asked to stop.
        private readonly System.Threading.SemaphoreSlim _engineLock =
            new System.Threading.SemaphoreSlim(1, 1);

        // Watchdog — detects dead sing-box process / TUN down and auto-restarts.
        private System.Threading.CancellationTokenSource? _watchdogCts;
        private const int WatchdogIntervalSeconds = 3;
        private const int WatchdogMaxRestartAttempts = 3;
        // Require N consecutive failed health checks before triggering recovery.
        // Prevents flap-recovery on momentary Windows route reshuffles where TUN
        // briefly appears down but comes back within a few seconds.
        //
        // Threshold 2 (6s total) — was 3 (9s). Mobile users lose connectivity
        // when the carrier switches cells or drops CGNAT state; shaving 3s off
        // the recovery trigger means users with flaky connections spend less
        // time staring at broken web pages before the engine restarts.
        // Single-tick flaps (1 fail out of 2) still don't trigger recovery.
        private const int WatchdogFailureThreshold = 2;

        // Working-hours watchdog — LOCAL ONLY, no BE polling.
        //
        // Shift start/end + TZ are received once on initial connect (via check-user
        // response) and cached. Every 15 min we compare current shift-TZ time to
        // that window + 5-min buffer. When outside → auto-disconnect.
        //
        // Zero BE traffic after connect. Zero DB load. Zero rate-limit risk.
        private System.Threading.CancellationTokenSource? _hoursPollerCts;
        private const int HoursCheckMinutes = 15;
        private const int HoursShiftBufferMinutes = 5;        // matches BE buffer
        private const int DefaultShiftTzOffsetMinutes = 7 * 60; // +07:00 Bangkok
        private string? _shiftStart, _shiftEnd;                // "HH:mm"
        private int _shiftTzOffsetMinutes = DefaultShiftTzOffsetMinutes;

        // Screenshot service
        private readonly ScreenshotService _screenshotService = new();

        // Sing-box TUN engine — L3 tunnel via wintun, captures all traffic.
        private readonly SingBoxService _singBox = new();

        // v1.4.3-alpha: detects PC-level network drops ("no route to internet"
        // storms) so the watchdog can pause instead of restart-spam. See
        // Services/NetworkHealthMonitor.cs header for rationale.
        private readonly NetworkHealthMonitor _netHealth = new();
        private volatile bool _pausedForNetwork = false;
        private ServerItem? _lastConnectedServer;

        // Language Manager
        private readonly LanguageManager _lang = LanguageManager.Instance;

        public MainWindow()
        {
            InitializeComponent();

            _apiService = new ApiService();

            // v1.4.3-alpha: wire the network-health monitor into sing-box so
            // stderr feeds it, and subscribe to lost/restored events.
            // Honours AppConfig.NetHealthEnabled — if the config disables it,
            // SingBoxService.NetHealth stays null and the behaviour is
            // identical to v1.4.2 (no pause/resume, standard watchdog).
            if (AppConfig.NetHealthEnabled)
            {
                _singBox.NetHealth = _netHealth;
                _netHealth.NetworkLost += OnNetHealthLost;
                _netHealth.NetworkRestored += OnNetHealthRestored;
                Services.Logger.AppLog(
                    $"[MainWindow] NetHealth enabled (stormCount={_netHealth.NoRouteStormCount}, " +
                    $"window={_netHealth.NoRouteStormWindow.TotalSeconds}s, " +
                    $"pollInterval={_netHealth.RecoveryPollInterval.TotalSeconds}s)");
            }
            else
            {
                Services.Logger.AppLog("[MainWindow] NetHealth disabled via appsettings — v1.4.2 behaviour");
            }

            // Register emergency teardown for shutdown/logoff paths.
            // Uses StopImmediate (no slow pnputil adapter-cleanup step) because
            // logoff/shutdown handlers are time-bounded — Windows will kill us
            // if we take too long. Wintun self-cleans on process death; next
            // startup's CleanupStaleTun will catch any leftover.
            App.EmergencyStop = () =>
            {
                try { _singBox.StopImmediate(); } catch { }
            };

            // Initialize timers
            _connectionTimer = new DispatcherTimer();
            _connectionTimer.Interval = TimeSpan.FromSeconds(1);
            _connectionTimer.Tick += ConnectionTimer_Tick;

            _speedTimer = new DispatcherTimer();
            _speedTimer.Interval = TimeSpan.FromSeconds(1);
            _speedTimer.Tick += SpeedTimer_Tick;

            // Invalidate cached NIC list whenever Windows reports a network
            // change (adapter plug/unplug, IP reassignment, Wi-Fi AP change).
            // Fires on a ThreadPool thread, so the volatile-flag approach is
            // sufficient — the UI-thread SpeedTimer_Tick picks it up safely.
            NetworkChange.NetworkAddressChanged += OnNetworkAddressChanged;
            NetworkChange.NetworkAvailabilityChanged += OnNetworkAvailabilityChanged;

            // Subscribe to language changes
            _lang.LanguageChanged += OnLanguageChanged;

            // Verify sing-box.exe is bundled
            var singboxPath = Path.Combine(
                Path.GetDirectoryName(Environment.ProcessPath ?? AppDomain.CurrentDomain.BaseDirectory)!,
                "core", "sing-box.exe");
            if (!File.Exists(singboxPath))
            {
                TxtStatus.Text = "sing-box.exe not found";
            }
        }

        private void Window_Loaded(object sender, RoutedEventArgs e)
        {
            // Restore saved username
            var session = UserSession.Instance;
            if (!string.IsNullOrEmpty(session.Username))
            {
                TxtUsername.Text = session.Username;
            }

            // Initialize disconnected state
            UpdatePowerButton(false);
            UpdateSelectedAppsDisplay();
            UpdateUILanguage();
        }

        #region Timer

        private void ConnectionTimer_Tick(object? sender, EventArgs e)
        {
            if (_isRunning)
            {
                var elapsed = DateTime.Now - _connectionStartTime;
                TxtConnectedTime.Text = elapsed.ToString(@"hh\:mm\:ss");
            }
        }

        private void OnNetworkAddressChanged(object? sender, EventArgs e)
            => _physicalNicsStale = true;

        private void OnNetworkAvailabilityChanged(object? sender, NetworkAvailabilityEventArgs e)
            => _physicalNicsStale = true;

        /// <summary>
        /// v1.4.3-alpha: PC lost internet (storm of "no route to internet"
        /// on sing-box stderr + no physical NIC up). Stop sing-box so it
        /// can't spam more errors and eventually crash with exit=-1. The
        /// working-hours poller and screenshot service keep running — they
        /// handle their own retries and don't need the tunnel.
        /// </summary>
        private void OnNetHealthLost(object? sender, EventArgs e)
        {
            if (!_isRunning) return;
            _pausedForNetwork = true;
            Services.Logger.AppLog("[MainWindow] pausing sing-box — waiting for network");
            try { _singBox.StopImmediate(); }
            catch (Exception ex) { Services.Logger.AppLog($"[MainWindow] StopImmediate threw: {ex.Message}"); }

            // UI: show pause state. Must marshal — event fires on a
            // ThreadPool thread.
            Dispatcher.BeginInvoke(() =>
            {
                try { TxtStatus.Text = _lang.Get("WaitingForNetwork") ?? "Waiting for network..."; } catch { }
            });
        }

        /// <summary>
        /// v1.4.3-alpha: physical NIC is back. Restart sing-box with the
        /// same server used before the pause. If the user pressed Disconnect
        /// while paused, _isRunning is already false and we do nothing.
        /// </summary>
        private async void OnNetHealthRestored(object? sender, EventArgs e)
        {
            if (!_pausedForNetwork) return;
            _pausedForNetwork = false;
            if (!_isRunning || _lastConnectedServer == null)
            {
                Services.Logger.AppLog("[MainWindow] network restored but not connected — skipping restart");
                return;
            }

            Services.Logger.AppLog("[MainWindow] network restored — restarting sing-box");
            try
            {
                await _singBox.StartAsync(_lastConnectedServer, UserSession.Instance.SelectedApps);
                _ = Dispatcher.BeginInvoke(() =>
                {
                    try { TxtStatus.Text = _lang.Get("Connected") ?? "Connected"; } catch { }
                });
            }
            catch (Exception ex)
            {
                Services.Logger.AppLog($"[MainWindow] restart after network restore FAILED: {ex.Message}");
                // Leave _pausedForNetwork=false so watchdog can take over.
                // It will probably try RecoverEngineAsync which re-fetches
                // the server from BE — matches existing v1.4.2 FIX-2 path.
            }
        }

        /// <summary>
        /// Enumerate and filter physical NICs — expensive (~5–15 ms on machines
        /// with many virtual adapters). Called only when the cache is stale,
        /// not on every 1Hz tick.
        ///
        /// Filters out: loopback, virtual/container adapters (Hyper-V/VMware/WSL/
        /// VirtualBox), wintun (our own TUN), and tunnel-type adapters.
        /// Keeps: up-state ethernet + Wi-Fi, which give correct download/upload
        /// direction (wintun lies).
        /// </summary>
        private static System.Collections.Generic.List<NetworkInterface> EnumeratePhysicalNics()
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up
                         && n.NetworkInterfaceType != NetworkInterfaceType.Loopback
                         && n.NetworkInterfaceType != NetworkInterfaceType.Tunnel
                         && !n.Name.Equals(SingBoxConfig.TunInterfaceName, StringComparison.OrdinalIgnoreCase)
                         && !n.Description.Contains("Virtual", StringComparison.OrdinalIgnoreCase)
                         && !n.Description.Contains("Hyper-V", StringComparison.OrdinalIgnoreCase)
                         && !n.Description.Contains("VMware", StringComparison.OrdinalIgnoreCase)
                         && !n.Description.Contains("VirtualBox", StringComparison.OrdinalIgnoreCase)
                         && !n.Description.Contains("WSL", StringComparison.OrdinalIgnoreCase)
                         && !n.Description.Contains("wintun", StringComparison.OrdinalIgnoreCase)
                         && !n.Description.Contains("Loopback", StringComparison.OrdinalIgnoreCase))
                .ToList();
        }

        private void SpeedTimer_Tick(object? sender, EventArgs e)
        {
            try
            {
                // Traffic path: app ⇄ TUN ⇄ sing-box ⇄ ETHERNET ⇄ VLESS server
                // Counting ethernet = VLESS-wrapped real traffic (~few % TLS overhead
                // vs user-visible rate — acceptable accuracy). TUN counters are bogus
                // (wintun reports total bytes on both directions).
                //
                // NIC list is cached and only refreshed on NetworkAddressChanged so
                // this tick is O(count_of_physical_nics) — usually 1 or 2.
                if (_physicalNicsStale || _physicalNics == null)
                {
                    _physicalNics = EnumeratePhysicalNics();
                    _physicalNicsStale = false;
                    // NIC set changed → counters are no longer comparable to last sample
                    _lastBytesReceived = 0;
                    _lastBytesSent = 0;
                    _lastSpeedSampleAt = default;
                }

                long totalReceived = 0, totalSent = 0;
                foreach (var ni in _physicalNics)
                {
                    try
                    {
                        var stats = ni.GetIPv4Statistics();
                        totalReceived += stats.BytesReceived;
                        totalSent += stats.BytesSent;
                    }
                    catch
                    {
                        // Adapter disappeared between cache build and now — mark
                        // cache stale so we rebuild next tick.
                        _physicalNicsStale = true;
                    }
                }

                var now = DateTime.UtcNow;
                if (_lastBytesReceived > 0 && _lastSpeedSampleAt != default)
                {
                    var seconds = (now - _lastSpeedSampleAt).TotalSeconds;
                    if (seconds > 0.1)
                    {
                        var downBps = (long)((totalReceived - _lastBytesReceived) / seconds);
                        var upBps = (long)((totalSent - _lastBytesSent) / seconds);
                        TxtDownloadSpeed.Text = FormatSpeed(downBps);
                        TxtUploadSpeed.Text = FormatSpeed(upBps);
                    }
                }

                _lastBytesReceived = totalReceived;
                _lastBytesSent = totalSent;
                _lastSpeedSampleAt = now;
            }
            catch { }
        }

        private static string FormatSpeed(long bytesPerSecond)
        {
            if (bytesPerSecond < 0) bytesPerSecond = 0;
            double bitsPerSecond = bytesPerSecond * 8.0;
            if (bitsPerSecond < 1000)
                return $"{bitsPerSecond:F0} bps";
            if (bitsPerSecond < 1_000_000)
                return $"{bitsPerSecond / 1000.0:F1} Kbps";
            if (bitsPerSecond < 1_000_000_000)
                return $"{bitsPerSecond / 1_000_000.0:F1} Mbps";
            return $"{bitsPerSecond / 1_000_000_000.0:F2} Gbps";
        }

        #endregion

        #region Power Button / Connect

        private void TxtUsername_KeyDown(object sender, KeyEventArgs e)
        {
            if (e.Key == Key.Enter)
            {
                BtnPower_Click(sender, new RoutedEventArgs());
            }
        }

        private async void BtnPower_Click(object sender, RoutedEventArgs e)
        {
            // Disable immediately so a quick double-click can't trigger a second
            // Start/Stop before the first completes. Re-enabled inside Start/Stop
            // once the respective operation finishes.
            BtnPower.IsEnabled = false;

            try
            {
                if (_isRunning)
                    await StopProxyAsync();
                else
                    await StartProxy();
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"[BtnPower_Click] {ex}");
                BtnPower.IsEnabled = true;
            }
        }

        private async Task StartProxy()
        {
            if (_isRunning) { BtnPower.IsEnabled = true; return; }

            var username = TxtUsername.Text.Trim();
            if (string.IsNullOrEmpty(username))
            {
                SetStatus(_lang["EnterUsernamePrompt"], Colors.Orange);
                BtnPower.IsEnabled = true;
                return;
            }

            if (!EnsureProxyTargetsSelected())
            {
                BtnPower.IsEnabled = true;
                return;
            }

            await _engineLock.WaitAsync();
            try
            {
                if (!await Services.UpdateService.CanConnectAsync(this))
                {
                    SetStatus("Update required. Install the latest version to connect.", Colors.Orange);
                    return;
                }

                // Disable input during connect
                TxtUsername.IsEnabled = false;
                SetStatus(_lang["Connecting"], Colors.Yellow);

                // Save username
                UserSession.Instance.SetUsername(username);

                // Call BE_PROXY check-user. Differentiated errors — user sees the
                // actual failure reason instead of "Invalid user" for every case.
                Services.Logger.AppLog($"[StartProxy] connecting as '{username}'");
                // Resolve 2FA (Google Authenticator) if the account requires it —
                // prompts for the code / QR and retries. null = user cancelled.
                var api = await ResolveConnectWithOtpAsync(username);
                if (api == null)
                {
                    SetStatus(_lang["Disconnected"], Colors.Gray);
                    Services.Logger.AppLog("[StartProxy] cancelled at 2FA prompt");
                    TxtUsername.IsEnabled = true;
                    BtnPower.IsEnabled = true;
                    return;
                }
                if (!api.IsSuccess)
                {
                    switch (api.Error)
                    {
                        case CheckUserErrorKind.Network:
                            SetStatus(_lang["CannotReachServer"], Colors.Red);
                            break;
                        case CheckUserErrorKind.HttpError:
                            SetStatus(_lang.Get("ServerError", api.HttpStatus ?? 0), Colors.Red);
                            break;
                        case CheckUserErrorKind.BadResponse:
                            SetStatus(_lang["BadServerResponse"], Colors.Red);
                            break;
                        default:
                            // success-shaped response but status != "success" → really invalid user
                            SetStatus(_lang["InvalidUser"], Colors.Red);
                            break;
                    }
                    Services.Logger.AppLog($"[StartProxy] check-user FAILED: kind={api.Error} http={api.HttpStatus} detail={api.ErrorDetail}");
                    TxtUsername.IsEnabled = true;
                    BtnPower.IsEnabled = true;
                    return;
                }

                var data = api.Response!.data;
                if (data == null)
                {
                    SetStatus(_lang["BadServerResponse"], Colors.Red);
                    TxtUsername.IsEnabled = true;
                    BtnPower.IsEnabled = true;
                    return;
                }

                if (data.reason == "DEVICE_MISMATCH")
                {
                    SetStatus(_lang["DeviceMismatch"], Colors.Red);
                    Services.Logger.AppLog("[StartProxy] refused: DEVICE_MISMATCH (account bound to another device)");
                    TxtUsername.IsEnabled = true;
                    BtnPower.IsEnabled = true;
                    return;
                }

                if (!data.status)
                {
                    SetStatus(_lang["OutsideWorkingHours"], Colors.Red);
                    Services.Logger.AppLog($"[StartProxy] refused: outside working hours (start={data.start_time} end={data.end_time})");
                    TxtUsername.IsEnabled = true;
                    BtnPower.IsEnabled = true;
                    return;
                }

                if (string.IsNullOrEmpty(data.url))
                {
                    SetStatus(_lang["ServerNotFound"], Colors.Red);
                    Services.Logger.AppLog("[StartProxy] no proxy URL returned (server not found / not assigned)");
                    TxtUsername.IsEnabled = true;
                    BtnPower.IsEnabled = true;
                    return;
                }

                // Store proxy info
                UserSession.Instance.SetProxyInfo(data.url, data.server ?? "--");
                Services.Logger.AppLog($"[StartProxy] check-user OK — server={data.server}, starting sing-box");

                // Remember shift window + TZ so HoursPoller can check locally.
                // TZ defaults to Bangkok (+07:00); BE may override via shift_tz_offset_minutes.
                _shiftStart = data.start_time;
                _shiftEnd = data.end_time;
                _shiftTzOffsetMinutes = data.shift_tz_offset_minutes ?? DefaultShiftTzOffsetMinutes;

                var server = UserSession.Instance.SelectedServer;
                if (server == null)
                {
                    SetStatus(_lang["InvalidProxyUrl"], Colors.Red);
                    TxtUsername.IsEnabled = true;
                    BtnPower.IsEnabled = true;
                    return;
                }

                // Update server name display
                TxtServerName.Text = data.server ?? "--";

                // Sing-box TUN — captures all traffic at L3, no leaks.
                await _singBox.StartAsync(server, UserSession.Instance.SelectedApps);

                _isRunning = true;
                // v1.4.3-alpha: remember server so network-restored handler
                // can restart with the same target without another server
                // lookup.
                _lastConnectedServer = server;

                // Start screenshot capture
                _screenshotService.Start(username);

                // Start timers
                _connectionStartTime = DateTime.Now;
                _connectionTimer?.Start();
                _lastBytesReceived = 0;
                _lastBytesSent = 0;
                _lastSpeedSampleAt = default;
                _speedTimer?.Start();

                // Start watchdog — detects sing-box crash or TUN drop and restarts the engine.
                StartWatchdog();

                // Start working-hours poller — local re-check. First run is immediate
                // so a connect made just before shift-end auto-disconnects right away.
                StartHoursPoller(username);

                // Update UI
                BtnPower.IsEnabled = true;
                SetStatus(_lang["Connected"], Colors.LimeGreen);
                UpdatePowerButton(true);
            }
            catch (Exception ex)
            {
                SetStatus(_lang["ErrorTitle"], Colors.Red);
                MessageBox.Show(_lang.Get("FailedToStartProxy", ex.Message), _lang["ErrorTitle"], MessageBoxButton.OK, MessageBoxImage.Error);

                StopWatchdog();
                try { await _singBox.StopAsync(); } catch { }
                TxtUsername.IsEnabled = true;
                BtnPower.IsEnabled = true;
            }
            finally
            {
                _engineLock.Release();
            }
        }

        private async Task StopProxyAsync()
        {
            await _engineLock.WaitAsync();
            try
            {
                StopWatchdog();
                StopHoursPoller();
                _screenshotService.Stop();

                // Flip the flag first — watchdog's next iteration will exit
                // immediately instead of racing against our teardown.
                _isRunning = false;

                // Async — pnputil runs on a worker thread, UI stays responsive.
                try { await _singBox.StopAsync(); } catch { }

                _connectionTimer?.Stop();
                _speedTimer?.Stop();
                TxtConnectedTime.Text = "00:00:00";
                TxtDownloadSpeed.Text = "0 KB/s";
                TxtUploadSpeed.Text = "0 KB/s";

                TxtUsername.IsEnabled = true;
                BtnPower.IsEnabled = true;

                TxtServerName.Text = "--";
                UserSession.Instance.ClearProxy();

                SetStatus(_lang["Disconnected"], Colors.Red);
                UpdatePowerButton(false);
            }
            catch (Exception ex)
            {
                MessageBox.Show(_lang.Get("ErrorStopping", ex.Message), _lang["ErrorTitle"], MessageBoxButton.OK, MessageBoxImage.Error);
                BtnPower.IsEnabled = true;
            }
            finally
            {
                _engineLock.Release();
            }
        }

        #endregion

        #region App Selection

        private void CardApps_MouseLeftButtonDown(object sender, MouseButtonEventArgs e)
        {
            OpenAppSelection();
        }

        private void OpenAppSelection()
        {
            ShowAppSelectionDialog();
        }

        private bool EnsureProxyTargetsSelected()
        {
            // DEV build: do NOT force app selection. Connecting with 0 apps selected
            // = full tunnel (SingBoxConfig sets route.final = "vless-out"). This is
            // the intentional difference between the DEV and PROD clients.
            return true;
        }

        private bool ShowAppSelectionDialog()
        {
            var currentApps = UserSession.Instance.SelectedApps.ToList();

            var selector = new AppSelectorWindow(currentApps)
            {
                Owner = this
            };

            if (selector.ShowDialog() == true)
            {
                UserSession.Instance.SetSelectedApps(
                    new HashSet<string>(selector.SelectedAppNames, StringComparer.OrdinalIgnoreCase));
                UpdateSelectedAppsDisplay();
                return true;
            }

            return false;
        }

        private void UpdateSelectedAppsDisplay()
        {
            var apps = UserSession.Instance.SelectedApps;
            if (apps.Count > 0)
            {
                TxtSelectedApps.Text = _lang.Get(
                    "TargetsSelectedCount",
                    apps.Count,
                    apps.Count > 1 ? "s" : string.Empty);
            }
            else
            {
                TxtSelectedApps.Text = _lang["NoTargetsSelected"];
            }
        }

        #endregion


        #region Watchdog

        private void StartWatchdog()
        {
            StopWatchdog();
            _watchdogCts = new System.Threading.CancellationTokenSource();
            _ = WatchdogLoopAsync(_watchdogCts.Token);
        }

        private void StopWatchdog()
        {
            try { _watchdogCts?.Cancel(); } catch { }
            _watchdogCts = null;
        }

        // ── Working-hours poller ────────────────────────────────
        private void StartHoursPoller(string username)
        {
            StopHoursPoller();
            _hoursPollerCts = new System.Threading.CancellationTokenSource();
            _ = HoursPollerLoopAsync(username, _hoursPollerCts.Token);
        }

        private void StopHoursPoller()
        {
            try { _hoursPollerCts?.Cancel(); } catch { }
            _hoursPollerCts = null;
        }

        private async Task HoursPollerLoopAsync(string username, System.Threading.CancellationToken ct)
        {
            // First check runs immediately — a user who connects 3 minutes before
            // shift-end otherwise gets 15 more minutes of non-work activity
            // logged. Then poll every 15 min.
            while (!ct.IsCancellationRequested)
            {
                if (!_isRunning) return;

                // LOCAL time check — no BE call
                if (IsOutsideShiftLocal())
                {
                    Debug.WriteLine($"[HoursPoller] Outside shift {_shiftStart}→{_shiftEnd} (tz+{_shiftTzOffsetMinutes}m) — auto-disconnect");
                    // Dispatcher.InvokeAsync(Func<Task>) returns DispatcherOperation<Task>;
                    // we need .Task.Unwrap() to await the inner Task, otherwise we'd
                    // only wait for the dispatch itself, not the actual StopProxyAsync.
                    try
                    {
                        await Dispatcher.InvokeAsync(async () =>
                        {
                            await StopProxyAsync();
                            SetStatus(_lang["OutsideWorkingHours"], Colors.Red);
                        }).Task.Unwrap();
                    }
                    catch (Exception ex) { Debug.WriteLine($"[HoursPoller] StopProxyAsync error: {ex.Message}"); }
                    return;
                }

                try
                {
                    await Task.Delay(TimeSpan.FromMinutes(HoursCheckMinutes), ct);
                }
                catch (OperationCanceledException) { return; }
            }
        }

        /// <summary>
        /// Compare shift-TZ time against stored shift window.
        /// Returns true if current time is outside [start - buffer, end + buffer].
        /// Handles overnight shifts (end &lt; start → wraps past midnight).
        ///
        /// The shift TZ offset comes from BE (check-user response) so shifts
        /// defined in a non-Bangkok TZ work correctly for users whose Windows
        /// clock is on a different zone. Defaults to +07:00 when not provided.
        /// </summary>
        private bool IsOutsideShiftLocal()
        {
            if (string.IsNullOrWhiteSpace(_shiftStart) || string.IsNullOrWhiteSpace(_shiftEnd))
                return false; // no shift configured → allow anytime (matches BE)

            if (!TryParseHHmm(_shiftStart, out int startMin) || !TryParseHHmm(_shiftEnd, out int endMin))
                return false; // malformed — fail open so user isn't stuck offline

            const int DAY = 24 * 60;
            startMin = ((startMin - HoursShiftBufferMinutes) % DAY + DAY) % DAY;
            endMin = (endMin + HoursShiftBufferMinutes) % DAY;

            var shiftLocal = DateTime.UtcNow.AddMinutes(_shiftTzOffsetMinutes);
            int cur = shiftLocal.Hour * 60 + shiftLocal.Minute;

            bool within = startMin <= endMin
                ? (cur >= startMin && cur <= endMin)
                : (cur >= startMin || cur <= endMin);
            return !within;
        }

        private static bool TryParseHHmm(string s, out int minutes)
        {
            minutes = 0;
            var parts = s.Split(':');
            if (parts.Length < 2) return false;
            if (!int.TryParse(parts[0], out int h) || !int.TryParse(parts[1], out int m)) return false;
            if (h < 0 || h > 23 || m < 0 || m > 59) return false;
            minutes = h * 60 + m;
            return true;
        }

        private async Task WatchdogLoopAsync(System.Threading.CancellationToken ct)
        {
            int consecutiveFailures = 0;
            Services.Logger.AppLog("[Watchdog] started");

            while (!ct.IsCancellationRequested)
            {
                try
                {
                    await Task.Delay(TimeSpan.FromSeconds(WatchdogIntervalSeconds), ct);
                }
                catch (OperationCanceledException) { return; }

                if (!_isRunning) return;

                // v1.4.3-alpha: skip health checks while paused for network.
                // OnNetHealthRestored will unpause and restart sing-box when
                // the physical NIC is back — the watchdog has nothing useful
                // to do in the meantime except reset its fail counter.
                if (_pausedForNetwork)
                {
                    consecutiveFailures = 0;
                    continue;
                }

                // Check: sing-box process alive + TUN interface up.
                // Require N consecutive failures before recovering — a single 3s
                // poll returning false can happen during Windows route reshuffles
                // and triggering full teardown+restart costs the user ~20-40s of
                // broken connectivity for what is usually a transient blip.
                if (await IsEngineHealthyAsync())
                {
                    if (consecutiveFailures > 0)
                        Services.Logger.AppLog($"[Watchdog] recovered without restart (after {consecutiveFailures} fail(s))");
                    consecutiveFailures = 0;
                    continue;
                }

                consecutiveFailures++;
                var reason = DescribeHealthFailure();
                Debug.WriteLine($"[Watchdog] Health fail {consecutiveFailures}/{WatchdogFailureThreshold} — {reason}");
                Services.Logger.AppLog($"[Watchdog] health fail {consecutiveFailures}/{WatchdogFailureThreshold} — {reason}");

                if (consecutiveFailures >= WatchdogFailureThreshold)
                {
                    // v1.4.3-alpha: if net-health says PC has no internet,
                    // don't restart sing-box — wait for NetworkRestored.
                    if (_netHealth.IsNetworkDown)
                    {
                        Services.Logger.AppLog("[Watchdog] threshold reached but NetHealth=DOWN — deferring recovery until network returns");
                        consecutiveFailures = 0;
                        continue;
                    }

                    Debug.WriteLine("[Watchdog] Threshold reached — attempting recovery");
                    Services.Logger.AppLog("[Watchdog] threshold reached — entering RecoverEngineAsync");
                    await RecoverEngineAsync(ct);
                    consecutiveFailures = 0;
                }
            }

            Services.Logger.AppLog("[Watchdog] stopped");
        }

        /// <summary>
        /// Human-readable reason for the latest health-check failure. Logged on
        /// every failed tick so post-mortem reading of app.log explains why the
        /// watchdog is counting failures toward a restart.
        /// </summary>
        private string DescribeHealthFailure()
        {
            if (!_singBox.IsRunning) return "sing-box process not running";
            if (!SingBoxService.IsTunInterfaceUp()) return "TUN interface not up";
            return "unknown";
        }

        private async Task<bool> IsEngineHealthyAsync()
        {
            if (!_singBox.IsRunning) return false;
            await Task.Yield();
            return SingBoxService.IsTunInterfaceUp();
        }

        private async Task RecoverEngineAsync(System.Threading.CancellationToken ct)
        {
            // Hold the engine lock across the whole recovery so a concurrent
            // user-click Disconnect can't leave sing-box running after the user
            // asked to stop. If Disconnect arrives first and acquires the lock,
            // _isRunning flips to false and we bail here.
            await _engineLock.WaitAsync(ct);
            try
            {
                if (ct.IsCancellationRequested || !_isRunning) return;

                Dispatcher.Invoke(() => SetStatus(_lang["Connecting"], Colors.Yellow));

                // Start with the cached server. On attempts after the first, we
                // re-call BE /users/check-user so a stale VLESS URL (UUID rotated
                // admin-side, or BE_PROXY now points at a different server) doesn't
                // make every retry fail with the same broken credentials.
                var server = UserSession.Instance.SelectedServer;
                var username = UserSession.Instance.Username;

                for (int attempt = 1; attempt <= WatchdogMaxRestartAttempts; attempt++)
                {
                    if (ct.IsCancellationRequested || !_isRunning) return;

                    Debug.WriteLine($"[Watchdog] Restart attempt {attempt}/{WatchdogMaxRestartAttempts}");
                    Services.Logger.AppLog($"[Watchdog] restart attempt {attempt}/{WatchdogMaxRestartAttempts} (server={UserSession.Instance.ServerName})");

                    try
                    {
                        try { await _singBox.StopAsync(); } catch { }
                        await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, attempt)), ct);
                        if (ct.IsCancellationRequested || !_isRunning) return;

                        // On retries (attempt ≥ 2), try fetching fresh credentials
                        // from BE. If BE is unreachable or says "outside hours",
                        // we keep trying the cached server — network blip is the
                        // most common failure mode and cached credentials usually
                        // still work after a transient glitch.
                        if (attempt >= 2 && !string.IsNullOrEmpty(username))
                        {
                            var refreshed = await TryRefreshServerAsync(username, ct);
                            if (refreshed != null)
                            {
                                server = refreshed;
                                Services.Logger.AppLog($"[Watchdog] refreshed VLESS URL from BE (server={UserSession.Instance.ServerName})");
                            }
                        }

                        if (server == null) throw new Exception("No server selected");
                        await _singBox.StartAsync(server, UserSession.Instance.SelectedApps);

                        if (ct.IsCancellationRequested || !_isRunning)
                        {
                            // User disconnected during restart — tear down what we just brought up
                            try { await _singBox.StopAsync(); } catch { }
                            return;
                        }

                        if (await IsEngineHealthyAsync())
                        {
                            Debug.WriteLine("[Watchdog] Recovered");
                            Services.Logger.AppLog($"[Watchdog] recovered on attempt {attempt}");
                            Dispatcher.Invoke(() => SetStatus(_lang["Connected"], Colors.LimeGreen));
                            return;
                        }
                    }
                    catch (OperationCanceledException) { return; }
                    catch (Exception ex)
                    {
                        Debug.WriteLine($"[Watchdog] Restart attempt {attempt} failed: {ex.Message}");
                        Services.Logger.AppLog($"[Watchdog] restart attempt {attempt} failed: {ex.Message}");
                    }
                }

                // All attempts failed — tear down UI to disconnected state.
                Debug.WriteLine("[Watchdog] Recovery failed — tearing down");
                Services.Logger.AppLog("[Watchdog] all recovery attempts exhausted — tearing down");
                try { await _singBox.StopAsync(); } catch { }

                await Dispatcher.InvokeAsync(() =>
                {
                    try
                    {
                        _screenshotService.Stop();

                        _isRunning = false;
                        _connectionTimer?.Stop();
                        _speedTimer?.Stop();
                        TxtConnectedTime.Text = "00:00:00";
                        TxtDownloadSpeed.Text = "0 KB/s";
                        TxtUploadSpeed.Text = "0 KB/s";
                        TxtUsername.IsEnabled = true;
                        BtnPower.IsEnabled = true;
                        TxtServerName.Text = "--";
                        UserSession.Instance.ClearProxy();

                        SetStatus(_lang["Disconnected"], Colors.Red);
                        UpdatePowerButton(false);
                    }
                    catch (Exception ex)
                    {
                        Debug.WriteLine($"[Watchdog] Teardown error: {ex.Message}");
                    }
                });
            }
            finally
            {
                try { _engineLock.Release(); } catch { }
            }
        }

        /// <summary>
        /// Runs check-user and, if the account has Google Authenticator 2FA enabled,
        /// drives the OTP flow: TOTP_ENROLL shows a QR to scan (first time), then a
        /// 6-digit code prompt; a valid code opens the connect session and returns
        /// the URL. Returns the final result, or null if the user cancelled a prompt.
        /// The watchdog (TryRefreshServerAsync) deliberately does NOT go through here
        /// — it polls without an OTP and rides the session the BE opened at connect.
        /// </summary>
        private async Task<CheckUserResult?> ResolveConnectWithOtpAsync(string username)
        {
            string? otp = null;
            for (int attempt = 0; attempt < 6; attempt++)
            {
                var api = await _apiService.CheckUserAsync(username, otp, manual: true);
                if (!api.IsSuccess) return api;   // network/http/invalid — caller shows it

                var reason = api.Response?.data?.reason;
                if (reason == "TOTP_ENROLL")
                {
                    // First-time setup: fetch the secret and show the QR together with
                    // the code box — the user scans it, then types their first code.
                    var enroll = await _apiService.EnrollTotpAsync(username);
                    otp = PromptOtp(enroll?.otpauth, enroll?.secret, null);
                    if (otp == null) return null; // cancelled
                    continue;
                }
                if (reason == "OTP_REQUIRED" || reason == "OTP_INVALID" || reason == "OTP_REUSED" || reason == "OTP_LOCKED")
                {
                    string? err = reason == "OTP_INVALID" ? _lang["OtpInvalid"]
                                : reason == "OTP_REUSED" ? _lang["OtpReused"]
                                : reason == "OTP_LOCKED" ? _lang["OtpLocked"]
                                : null;
                    otp = PromptOtp(null, null, err);
                    if (otp == null) return null; // cancelled
                    continue;
                }
                return api; // success (URL present) or a non-2FA reason handled by caller
            }
            return null; // too many attempts
        }

        /// <summary>Modal Google Authenticator prompt; returns the code or null if cancelled.</summary>
        private string? PromptOtp(string? otpauthUri, string? secret, string? error)
        {
            var dlg = new OtpPromptWindow(_lang, otpauthUri, secret, error) { Owner = this };
            var ok = dlg.ShowDialog();
            return ok == true ? dlg.EnteredCode : null;
        }


        /// <summary>
        /// Re-fetch the VLESS URL from BE_PROXY /users/check-user and update
        /// UserSession.SelectedServer. Called during watchdog recovery on retry
        /// attempts so a stale URL (UUID rotated / BE re-routed to a different
        /// server) doesn't cause every retry to fail with the same credentials.
        ///
        /// Returns the freshly-parsed ServerItem on success, or null on any
        /// failure — caller falls back to the cached server in that case, since
        /// transient BE network errors shouldn't prevent local reconnection.
        /// Returns null on "outside working hours" too; the hours poller handles
        /// that path separately via auto-disconnect.
        /// </summary>
        private async Task<MyProxyApp.Gui.Models.ServerItem?> TryRefreshServerAsync(string username, System.Threading.CancellationToken ct)
        {
            try
            {
                var api = await _apiService.CheckUserAsync(username);
                if (!api.IsSuccess || api.Response?.data == null)
                {
                    Services.Logger.AppLog($"[Watchdog] BE refresh failed ({api.Error}) — keeping cached URL");
                    return null;
                }

                var data = api.Response.data;
                if (!data.status || string.IsNullOrEmpty(data.url))
                {
                    Services.Logger.AppLog("[Watchdog] BE refresh returned no URL / outside hours — keeping cached URL");
                    return null;
                }

                UserSession.Instance.SetProxyInfo(data.url, data.server ?? "--");
                return UserSession.Instance.SelectedServer;
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception ex)
            {
                Services.Logger.AppLog($"[Watchdog] BE refresh threw: {ex.Message} — keeping cached URL");
                return null;
            }
        }

        #endregion
        #region UI Helpers

        private void SetStatus(string text, Color color)
        {
            TxtStatus.Text = text;
            StatusIndicator.Fill = new SolidColorBrush(color);
            TxtStatus.Foreground = new SolidColorBrush(color);
        }

        private void UpdatePowerButton(bool connected)
        {
            if (connected)
            {
                // Green connected state (LimeGreen-based)
                StatusIndicator.Fill = new SolidColorBrush(Color.FromRgb(50, 205, 50));
                TxtStatus.Foreground = new SolidColorBrush(Color.FromRgb(50, 205, 50));

                RingOuter.Stroke = new SolidColorBrush(Color.FromArgb(51, 50, 205, 50));
                RingMiddle.Stroke = new SolidColorBrush(Color.FromArgb(61, 50, 205, 50));
                RingInner.Stroke = new SolidColorBrush(Color.FromArgb(71, 50, 205, 50));

                var brush = new RadialGradientBrush();
                brush.Center = new Point(0.4, 0.4);
                brush.GradientOrigin = new Point(0.4, 0.4);
                brush.RadiusX = 0.6;
                brush.RadiusY = 0.6;
                brush.GradientStops.Add(new GradientStop(Color.FromRgb(50, 205, 50), 0));
                brush.GradientStops.Add(new GradientStop(Color.FromRgb(34, 170, 34), 1));

                var template = BtnPower.Template;
                if (template != null)
                {
                    var ellipse = template.FindName("PowerCircle", BtnPower) as System.Windows.Shapes.Ellipse;
                    if (ellipse != null) ellipse.Fill = brush;
                }
            }
            else
            {
                // Disconnected state (muted gray)
                StatusIndicator.Fill = new SolidColorBrush(Color.FromRgb(128, 128, 128));
                TxtStatus.Foreground = new SolidColorBrush(Color.FromRgb(128, 128, 128));

                RingOuter.Stroke = new SolidColorBrush(Color.FromArgb(51, 128, 128, 128));
                RingMiddle.Stroke = new SolidColorBrush(Color.FromArgb(61, 128, 128, 128));
                RingInner.Stroke = new SolidColorBrush(Color.FromArgb(71, 128, 128, 128));

                var brush = new RadialGradientBrush();
                brush.Center = new Point(0.4, 0.4);
                brush.GradientOrigin = new Point(0.4, 0.4);
                brush.RadiusX = 0.6;
                brush.RadiusY = 0.6;
                brush.GradientStops.Add(new GradientStop(Color.FromRgb(100, 100, 100), 0));
                brush.GradientStops.Add(new GradientStop(Color.FromRgb(60, 60, 60), 1));

                var template = BtnPower.Template;
                if (template != null)
                {
                    var ellipse = template.FindName("PowerCircle", BtnPower) as System.Windows.Shapes.Ellipse;
                    if (ellipse != null) ellipse.Fill = brush;
                }
            }
        }

        protected override void OnClosed(EventArgs e)
        {
            try
            {
                StopWatchdog();
                StopHoursPoller();
                _screenshotService.Stop();
                _screenshotService.Dispose();
                // StopImmediate — can't await in OnClosed override, and the slow
                // pnputil step isn't needed (wintun self-cleans on process death;
                // next startup's CleanupStaleTun catches leftovers).
                try { _singBox.StopImmediate(); } catch { }
                try { _singBox.Dispose(); } catch { }
                _connectionTimer?.Stop();
                _speedTimer?.Stop();
                try
                {
                    NetworkChange.NetworkAddressChanged -= OnNetworkAddressChanged;
                    NetworkChange.NetworkAvailabilityChanged -= OnNetworkAvailabilityChanged;
                }
                catch { }
                // v1.4.3-alpha
                try
                {
                    _netHealth.NetworkLost -= OnNetHealthLost;
                    _netHealth.NetworkRestored -= OnNetHealthRestored;
                    _netHealth.Dispose();
                }
                catch { }
                try { _engineLock.Dispose(); } catch { }
            }
            catch { }

            _lang.LanguageChanged -= OnLanguageChanged;
            base.OnClosed(e);

            // No Environment.Exit — WPF shutdown runs App.OnExit → GracefulShutdown
            // naturally. Forcing exit here bypasses pending async teardown and
            // SessionEnding/ProcessExit cleanup handlers.
        }

        #endregion

        #region Language Switching

        private void BtnLanguage_Click(object sender, RoutedEventArgs e)
        {
            var button = sender as Button;
            if (button == null) return;

            var popup = new Popup
            {
                PlacementTarget = button,
                Placement = PlacementMode.Bottom,
                StaysOpen = false,
                Width = 140
            };

            var border = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(42, 42, 42)),
                BorderBrush = new SolidColorBrush(Color.FromRgb(64, 64, 64)),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(4)
            };

            var stackPanel = new StackPanel();

            // English option
            var enPanel = new StackPanel { Orientation = Orientation.Horizontal };
            var enFlagBorder = new Border { Width = 20, Height = 14, CornerRadius = new CornerRadius(2), ClipToBounds = true, Margin = new Thickness(0, 0, 8, 0) };
            var enFlagImage = new Image { Stretch = Stretch.UniformToFill };
            try { enFlagImage.Source = new BitmapImage(new Uri("https://flagcdn.com/w40/gb.png")); } catch { }
            enFlagBorder.Child = enFlagImage;
            var enText = new TextBlock { Text = "English", VerticalAlignment = VerticalAlignment.Center };
            enPanel.Children.Add(enFlagBorder);
            enPanel.Children.Add(enText);

            var enButton = new Button
            {
                Content = enPanel,
                Background = Brushes.Transparent,
                Foreground = new SolidColorBrush(Color.FromRgb(248, 250, 252)),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(12, 8, 12, 8),
                HorizontalContentAlignment = HorizontalAlignment.Left,
                Cursor = Cursors.Hand
            };
            enButton.Click += (s, args) => { _lang.SetLanguage("EN"); popup.IsOpen = false; };

            // Thai option
            var thPanel = new StackPanel { Orientation = Orientation.Horizontal };
            var thFlagBorder = new Border { Width = 20, Height = 14, CornerRadius = new CornerRadius(2), ClipToBounds = true, Margin = new Thickness(0, 0, 8, 0) };
            var thFlagImage = new Image { Stretch = Stretch.UniformToFill };
            try { thFlagImage.Source = new BitmapImage(new Uri("https://flagcdn.com/w40/th.png")); } catch { }
            thFlagBorder.Child = thFlagImage;
            var thText = new TextBlock { Text = "Thai", VerticalAlignment = VerticalAlignment.Center };
            thPanel.Children.Add(thFlagBorder);
            thPanel.Children.Add(thText);

            var thButton = new Button
            {
                Content = thPanel,
                Background = Brushes.Transparent,
                Foreground = new SolidColorBrush(Color.FromRgb(248, 250, 252)),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(12, 8, 12, 8),
                HorizontalContentAlignment = HorizontalAlignment.Left,
                Cursor = Cursors.Hand
            };
            thButton.Click += (s, args) => { _lang.SetLanguage("TH"); popup.IsOpen = false; };

            // Chinese option
            var zhPanel = new StackPanel { Orientation = Orientation.Horizontal };
            var zhFlagBorder = new Border { Width = 20, Height = 14, CornerRadius = new CornerRadius(2), ClipToBounds = true, Margin = new Thickness(0, 0, 8, 0) };
            var zhFlagImage = new Image { Stretch = Stretch.UniformToFill };
            try { zhFlagImage.Source = new BitmapImage(new Uri("https://flagcdn.com/w40/cn.png")); } catch { }
            zhFlagBorder.Child = zhFlagImage;
            var zhText = new TextBlock { Text = "中文", VerticalAlignment = VerticalAlignment.Center };
            zhPanel.Children.Add(zhFlagBorder);
            zhPanel.Children.Add(zhText);

            var zhButton = new Button
            {
                Content = zhPanel,
                Background = Brushes.Transparent,
                Foreground = new SolidColorBrush(Color.FromRgb(248, 250, 252)),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(12, 8, 12, 8),
                HorizontalContentAlignment = HorizontalAlignment.Left,
                Cursor = Cursors.Hand
            };
            zhButton.Click += (s, args) => { _lang.SetLanguage("ZH"); popup.IsOpen = false; };

            // Highlight currently active language
            var activeBrush = new SolidColorBrush(Color.FromRgb(50, 205, 50));
            switch (_lang.CurrentLanguage)
            {
                case "TH": thButton.Background = activeBrush; break;
                case "ZH": zhButton.Background = activeBrush; break;
                default:   enButton.Background = activeBrush; break;
            }

            stackPanel.Children.Add(enButton);
            stackPanel.Children.Add(thButton);
            stackPanel.Children.Add(zhButton);
            border.Child = stackPanel;
            popup.Child = border;
            popup.IsOpen = true;
        }

        private void OnLanguageChanged(object? sender, EventArgs e)
        {
            UpdateUILanguage();
        }

        private void UpdateUILanguage()
        {
            var flagUrl = _lang.CurrentLanguage switch
            {
                "TH" => "https://flagcdn.com/w40/th.png",
                "ZH" => "https://flagcdn.com/w40/cn.png",
                _    => "https://flagcdn.com/w40/gb.png",
            };

            TxtLangCode.Text = _lang.CurrentLanguage;
            try { ImgLangFlag.Source = new BitmapImage(new Uri(flagUrl)); } catch { }

            TxtAppName.Text = Services.AppConfig.AppName;
            TxtAppVersion.Text = Services.AppConfig.AppVersion;
            TxtAppFooter.Text = $"{Services.AppConfig.AppName} {Services.AppConfig.AppVersion}";
            LblUsername.Text = _lang["Username"];
            TxtPleaseWait.Text = _lang["PleaseWait"];
            TxtSelectAppsTitle.Text = _lang["SelectTargets"];

            TxtStatus.Text = _isRunning ? _lang["Connected"] : _lang["Disconnected"];
            UpdateSelectedAppsDisplay();
        }

        #endregion
    }
}
