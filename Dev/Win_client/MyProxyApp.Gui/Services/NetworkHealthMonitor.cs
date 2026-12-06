using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.NetworkInformation;
using System.Threading;
using System.Threading.Tasks;

namespace MyProxyApp.Gui.Services
{
    /// <summary>
    /// Detects "PC has no internet" storms based on sing-box stderr + Windows
    /// network state, so the watchdog can PAUSE (not restart) when the user's
    /// physical link is down.
    ///
    /// Why this exists (from field log err_logs/sing-box-24-4-2026.log):
    ///   3 crashes (exit=-1) in 25 h. Each preceded by a burst of VLESS
    ///   failures with "no route to internet" — which is Windows telling
    ///   sing-box the TCP/IP stack has no default route. Restarting
    ///   sing-box during this state doesn't help (there's no net) and makes
    ///   it worse: stderr spam → FileLogger pressure → eventual exit=-1.
    ///
    /// Heuristic:
    ///   - Signal: stderr line contains "no route to internet".
    ///   - Trigger: ≥ NoRouteStormCount such lines within NoRouteStormWindow.
    ///   - Confirm: EnumeratePhysicalNics() returns 0 up adapters
    ///     (excludes loopback + TUN + virtual — see MainWindow).
    ///   - Reset:   NetworkChange.NetworkAvailabilityChanged OR a physical
    ///     NIC becomes Up again (polled every 2 s while in "down" state).
    ///
    /// Events are raised on a ThreadPool thread. Subscribers must marshal to
    /// UI thread themselves if they touch UI.
    /// </summary>
    public sealed class NetworkHealthMonitor : IDisposable
    {
        // Tunables — seeded from AppConfig (appsettings.json) so alpha
        // tuning can happen without a rebuild. Properties kept public in
        // case code overrides after construction (tests, wiring).
        public int NoRouteStormCount { get; set; } = AppConfig.NetHealthNoRouteStormCount;
        public TimeSpan NoRouteStormWindow { get; set; } =
            TimeSpan.FromSeconds(AppConfig.NetHealthNoRouteStormWindowSeconds);
        public TimeSpan RecoveryPollInterval { get; set; } =
            TimeSpan.FromSeconds(AppConfig.NetHealthRecoveryPollSeconds);

        /// <summary>
        /// True iff we have entered the "network down — sing-box paused" state.
        /// Watchdog must check this before triggering recovery; restarting
        /// sing-box while this is true is wasted work.
        /// </summary>
        public bool IsNetworkDown => _isDown;

        /// <summary>Fired once when storm → confirmed-down transition happens.</summary>
        public event EventHandler? NetworkLost;

        /// <summary>Fired once when physical NIC returns after a NetworkLost.</summary>
        public event EventHandler? NetworkRestored;

        private readonly Queue<DateTime> _noRouteEvents = new();
        private readonly object _gate = new();
        private volatile bool _isDown = false;
        private CancellationTokenSource? _recoveryCts;

        public NetworkHealthMonitor()
        {
            NetworkChange.NetworkAvailabilityChanged += OnNetworkAvailabilityChanged;
            NetworkChange.NetworkAddressChanged += OnNetworkAddressChanged;
        }

        /// <summary>
        /// Feed a stderr line from sing-box. Safe to call from the stderr
        /// reader thread. Returns fast; the heavy work (physical-NIC probe)
        /// only runs when storm threshold is hit.
        /// </summary>
        public void RecordSingBoxStderr(string line)
        {
            if (_isDown) return;              // already tracking; don't double-fire
            if (string.IsNullOrEmpty(line)) return;
            if (line.IndexOf("no route to internet", StringComparison.OrdinalIgnoreCase) < 0)
                return;

            DateTime now = DateTime.UtcNow;
            int count;
            lock (_gate)
            {
                _noRouteEvents.Enqueue(now);
                // drop anything older than the window
                var cutoff = now - NoRouteStormWindow;
                while (_noRouteEvents.Count > 0 && _noRouteEvents.Peek() < cutoff)
                    _noRouteEvents.Dequeue();
                count = _noRouteEvents.Count;
            }

            if (count >= NoRouteStormCount)
            {
                // Confirm: physical NICs truly down before we declare it.
                // One noisy line is not enough; a storm + no physical up =
                // ISP really dropped.
                if (!HasPhysicalNicUp())
                {
                    EnterDown();
                }
                else
                {
                    // Storm but physical is up — probably the VLESS server's
                    // upstream is down, not the PC. Don't trigger pause;
                    // let the regular watchdog handle it (server rotate).
                    Logger.AppLog("[NetHealth] no-route storm but physical NIC is up — deferring to watchdog");
                }
            }
        }

        private void EnterDown()
        {
            lock (_gate) { if (_isDown) return; _isDown = true; }
            Logger.AppLog("[NetHealth] NETWORK LOST — no-route storm + no physical NIC up. Pausing sing-box.");
            try { NetworkLost?.Invoke(this, EventArgs.Empty); } catch (Exception ex) { Logger.AppLog($"[NetHealth] NetworkLost handler threw: {ex.Message}"); }
            StartRecoveryPolling();
        }

        private void ExitDown(string reason)
        {
            lock (_gate)
            {
                if (!_isDown) return;
                _isDown = false;
                _noRouteEvents.Clear();
            }
            StopRecoveryPolling();
            Logger.AppLog($"[NetHealth] NETWORK RESTORED ({reason}) — resuming sing-box.");
            try { NetworkRestored?.Invoke(this, EventArgs.Empty); } catch (Exception ex) { Logger.AppLog($"[NetHealth] NetworkRestored handler threw: {ex.Message}"); }
        }

        /// <summary>
        /// Poll every RecoveryPollInterval: if Windows reports a physical NIC
        /// up AGAIN, fire Restored. Also driven by Windows events, this is
        /// the belt (events are the braces).
        /// </summary>
        private void StartRecoveryPolling()
        {
            _recoveryCts?.Cancel();
            _recoveryCts = new CancellationTokenSource();
            var ct = _recoveryCts.Token;
            _ = Task.Run(async () =>
            {
                try
                {
                    while (!ct.IsCancellationRequested)
                    {
                        await Task.Delay(RecoveryPollInterval, ct).ConfigureAwait(false);
                        if (HasPhysicalNicUp())
                        {
                            ExitDown("poll-nic-up");
                            return;
                        }
                    }
                }
                catch (OperationCanceledException) { }
                catch (Exception ex) { Logger.AppLog($"[NetHealth] recovery poll threw: {ex.Message}"); }
            }, ct);
        }

        private void StopRecoveryPolling()
        {
            try { _recoveryCts?.Cancel(); } catch { }
            _recoveryCts = null;
        }

        private void OnNetworkAvailabilityChanged(object? sender, NetworkAvailabilityEventArgs e)
        {
            // This fires when Windows itself believes the network came up.
            // We still re-verify physical NICs because the event can fire
            // for virtual adapters too.
            if (_isDown && e.IsAvailable && HasPhysicalNicUp())
            {
                ExitDown("NetworkAvailabilityChanged=true");
            }
        }

        private void OnNetworkAddressChanged(object? sender, EventArgs e)
        {
            // IP reassignment — if we're down, check if that gave us a real
            // interface back.
            if (_isDown && HasPhysicalNicUp())
            {
                ExitDown("NetworkAddressChanged");
            }
        }

        /// <summary>
        /// Count Up physical adapters, excluding loopback, virtual, and our
        /// own TUN. Mirrors MainWindow.EnumeratePhysicalNics so the two
        /// components agree on what "the user has real internet" means.
        /// </summary>
        private static bool HasPhysicalNicUp()
        {
            try
            {
                foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Tunnel) continue;
                    if (ni.Name.Equals(SingBoxConfig.TunInterfaceName, StringComparison.OrdinalIgnoreCase)) continue;
                    var desc = ni.Description ?? "";
                    if (desc.Contains("Virtual", StringComparison.OrdinalIgnoreCase)) continue;
                    if (desc.Contains("Hyper-V", StringComparison.OrdinalIgnoreCase)) continue;
                    if (desc.Contains("VMware", StringComparison.OrdinalIgnoreCase)) continue;
                    if (desc.Contains("VirtualBox", StringComparison.OrdinalIgnoreCase)) continue;
                    if (desc.Contains("WSL", StringComparison.OrdinalIgnoreCase)) continue;
                    if (desc.Contains("wintun", StringComparison.OrdinalIgnoreCase)) continue;
                    if (desc.Contains("Loopback", StringComparison.OrdinalIgnoreCase)) continue;
                    return true;
                }
            }
            catch { }
            return false;
        }

        public void Dispose()
        {
            StopRecoveryPolling();
            try { NetworkChange.NetworkAvailabilityChanged -= OnNetworkAvailabilityChanged; } catch { }
            try { NetworkChange.NetworkAddressChanged -= OnNetworkAddressChanged; } catch { }
        }
    }
}
