using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32;
using Newtonsoft.Json.Linq;

namespace MyProxyApp.Gui.Services
{
    public static class AppConfig
    {
        public static string BeProxyUrl { get; private set; } = "https://ok-proxy-v2-n.route-node.com";
        public static string AppName { get; private set; } = "OKProxy";
        public static string AppVersion { get; private set; } = "v1.5.1";

        // Stable per-machine fingerprint (SHA256 of Windows MachineGuid). Sent to BE
        // as deviceId so an account can be bound to one device (anti-share). Empty
        // string on failure → BE skips the check (grace, never blocks a real user).
        public static readonly string DeviceId = ComputeDeviceId();

        private static string ComputeDeviceId()
        {
            try
            {
                string? guid = null;
                using (var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                using (var sub = baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Cryptography"))
                {
                    guid = sub?.GetValue("MachineGuid") as string;
                }
                if (string.IsNullOrWhiteSpace(guid))
                    guid = Environment.MachineName + "|" + Environment.UserName; // fallback
                using var sha = SHA256.Create();
                var bytes = sha.ComputeHash(Encoding.UTF8.GetBytes("okproxy-device:" + guid));
                return Convert.ToHexString(bytes).ToLowerInvariant(); // 64 hex chars
            }
            catch
            {
                return ""; // empty → BE treats as grace (no lockout)
            }
        }

        // v1.4.3-alpha: NetworkHealthMonitor tunables — exposed so volunteers /
        // field can adjust without rebuilding. Defaults mirror the values set
        // in NetworkHealthMonitor itself (keep in sync).
        public static bool NetHealthEnabled { get; private set; } = true;
        public static int NetHealthNoRouteStormCount { get; private set; } = 5;
        public static int NetHealthNoRouteStormWindowSeconds { get; private set; } = 10;
        public static int NetHealthRecoveryPollSeconds { get; private set; } = 2;

        // Shared HttpClient for all outbound requests — direct (no system proxy),
        // one socket pool for the entire process. FORCED IPv4: some machines have a
        // broken/unrouted IPv6 path; when DNS returns an AAAA record .NET may try it
        // first and hang until timeout ("Request timeout (8s)") instead of falling
        // back to IPv4. We resolve A-records only and connect over IPv4.
        public static readonly HttpClient SharedHttp = CreateSharedHttp();

        private static HttpClient CreateSharedHttp()
        {
            var handler = new SocketsHttpHandler
            {
                UseProxy = false,
                ConnectTimeout = TimeSpan.FromSeconds(10),
                ConnectCallback = async (context, ct) =>
                {
                    var addrs = await Dns.GetHostAddressesAsync(
                        context.DnsEndPoint.Host, AddressFamily.InterNetwork, ct); // IPv4 only
                    if (addrs.Length == 0)
                        throw new SocketException((int)SocketError.HostNotFound);
                    var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp)
                    {
                        NoDelay = true
                    };
                    try
                    {
                        await socket.ConnectAsync(addrs, context.DnsEndPoint.Port, ct);
                        return new NetworkStream(socket, ownsSocket: true);
                    }
                    catch
                    {
                        socket.Dispose();
                        throw;
                    }
                }
            };
            return new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(60) };
        }

        static AppConfig()
        {
            try
            {
                var baseDir = AppContext.BaseDirectory;
                var baseCfg = LoadJson(Path.Combine(baseDir, "appsettings.json"));

                // Dev override: ASPNETCORE_ENVIRONMENT=Development OR DOTNET_ENVIRONMENT=Development OR Debugger attached
                var env = Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT")
                          ?? Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT");
                var isDev = string.Equals(env, "Development", StringComparison.OrdinalIgnoreCase)
                            || System.Diagnostics.Debugger.IsAttached;

                JObject? devCfg = null;
                if (isDev)
                {
                    devCfg = LoadJson(Path.Combine(baseDir, "appsettings.Development.json"));
                }

                BeProxyUrl = ReadString(devCfg, baseCfg, "BeProxyUrl", BeProxyUrl);
                AppName = ReadString(devCfg, baseCfg, "AppName", AppName);
                AppVersion = ReadString(devCfg, baseCfg, "AppVersion", AppVersion);

                // NetHealth block (optional — missing section = use compiled defaults)
                NetHealthEnabled = ReadBool(
                    devCfg?["NetHealth"] as JObject, baseCfg?["NetHealth"] as JObject,
                    "Enabled", NetHealthEnabled);
                NetHealthNoRouteStormCount = ReadInt(
                    devCfg?["NetHealth"] as JObject, baseCfg?["NetHealth"] as JObject,
                    "NoRouteStormCount", NetHealthNoRouteStormCount);
                NetHealthNoRouteStormWindowSeconds = ReadInt(
                    devCfg?["NetHealth"] as JObject, baseCfg?["NetHealth"] as JObject,
                    "NoRouteStormWindowSeconds", NetHealthNoRouteStormWindowSeconds);
                NetHealthRecoveryPollSeconds = ReadInt(
                    devCfg?["NetHealth"] as JObject, baseCfg?["NetHealth"] as JObject,
                    "RecoveryPollSeconds", NetHealthRecoveryPollSeconds);
            }
            catch
            {
                // Fall back to compiled defaults on any failure
            }
        }

        private static JObject? LoadJson(string path)
        {
            if (!File.Exists(path)) return null;
            try { return JObject.Parse(File.ReadAllText(path)); }
            catch { return null; }
        }

        private static string ReadString(JObject? primary, JObject? fallback, string key, string def)
        {
            var v = primary?[key]?.ToString();
            if (!string.IsNullOrWhiteSpace(v)) return v!;
            v = fallback?[key]?.ToString();
            return string.IsNullOrWhiteSpace(v) ? def : v!;
        }

        private static int ReadInt(JObject? primary, JObject? fallback, string key, int def)
        {
            var raw = primary?[key]?.ToString() ?? fallback?[key]?.ToString();
            return int.TryParse(raw, out var n) ? n : def;
        }

        private static bool ReadBool(JObject? primary, JObject? fallback, string key, bool def)
        {
            var raw = primary?[key]?.ToString() ?? fallback?[key]?.ToString();
            return bool.TryParse(raw, out var b) ? b : def;
        }
    }
}
