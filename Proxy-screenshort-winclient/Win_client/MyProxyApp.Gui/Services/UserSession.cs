using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text.Json;
using MyProxyApp.Gui.Models;

namespace MyProxyApp.Gui.Services
{
    public class UserSession
    {
        private static UserSession? _instance;
        private static readonly object _lock = new();

        private readonly string _sessionFilePath;

        public string Username { get; private set; } = "";

        // Server info from BE_PROXY check-user response
        public string ProxyUrl { get; private set; } = "";
        public string ServerName { get; private set; } = "";

        // Parsed proxy details
        public ServerItem? SelectedServer { get; private set; }

        // Selected apps for split tunneling
        public HashSet<string> SelectedApps { get; } = new();

        public static UserSession Instance
        {
            get
            {
                if (_instance == null)
                {
                    lock (_lock)
                    {
                        _instance ??= new UserSession();
                    }
                }
                return _instance;
            }
        }

        private UserSession()
        {
            _sessionFilePath = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "OKProxy",
                "session.json"
            );

            LoadSession();
        }

        public void SetUsername(string username)
        {
            Username = username;
            SaveSession();
        }

        public void SetProxyInfo(string proxyUrl, string serverName)
        {
            ProxyUrl = proxyUrl;
            ServerName = serverName;
            SelectedServer = ParseProxyUrl(proxyUrl, serverName);
            SaveSession();
        }

        public void SetSelectedApps(HashSet<string> apps)
        {
            SelectedApps.Clear();
            foreach (var app in apps)
                SelectedApps.Add(app);
            SaveSession();
        }

        public void ClearProxy()
        {
            ProxyUrl = "";
            ServerName = "";
            SelectedServer = null;
            SaveSession();
        }

        /// <summary>
        /// Parse VLESS share URL: vless://uuid@host:port?security=tls&sni=host&type=tcp#label
        /// Username (label) comes from the URL fragment; SNI defaults to host when absent.
        /// </summary>
        private static ServerItem? ParseProxyUrl(string proxyUrl, string serverName)
        {
            if (string.IsNullOrWhiteSpace(proxyUrl)) return null;

            try
            {
                if (!proxyUrl.StartsWith("vless://", StringComparison.OrdinalIgnoreCase))
                    return null;

                var body = proxyUrl.Substring("vless://".Length);

                // Split fragment (#label) — URL-encoded
                var hashIndex = body.IndexOf('#');
                var label = "";
                if (hashIndex >= 0)
                {
                    label = Uri.UnescapeDataString(body.Substring(hashIndex + 1));
                    body = body.Substring(0, hashIndex);
                }

                // Split query (?...)
                var qIndex = body.IndexOf('?');
                var query = "";
                if (qIndex >= 0)
                {
                    query = body.Substring(qIndex + 1);
                    body = body.Substring(0, qIndex);
                }

                // Now body = uuid@host:port
                var atIndex = body.LastIndexOf('@');
                if (atIndex < 0) return null;

                var uuid = body.Substring(0, atIndex);
                var hostPort = body.Substring(atIndex + 1);

                var colonInHostPort = hostPort.LastIndexOf(':');
                if (colonInHostPort < 0) return null;

                var host = hostPort.Substring(0, colonInHostPort);
                if (!int.TryParse(hostPort.Substring(colonInHostPort + 1), out var port))
                    return null;

                string? sni = null;
                string security = "tls";
                string publicKey = "";
                string shortId = "";
                string fingerprint = "chrome";
                string flow = "";
                if (!string.IsNullOrEmpty(query))
                {
                    foreach (var pair in query.Split('&'))
                    {
                        var eq = pair.IndexOf('=');
                        if (eq <= 0) continue;
                        var key = pair.Substring(0, eq);
                        var value = Uri.UnescapeDataString(pair.Substring(eq + 1));
                        switch (key.ToLowerInvariant())
                        {
                            case "sni": sni = value; break;
                            // REALITY params (present only on VLESS+REALITY share URLs):
                            //   security=reality & pbk=<pubkey> & sid=<shortid> & fp=<fingerprint> & flow=<flow>
                            case "security": security = value; break;
                            case "pbk": publicKey = value; break;
                            case "sid": shortId = value; break;
                            case "fp": if (!string.IsNullOrWhiteSpace(value)) fingerprint = value; break;
                            case "flow": flow = value; break;
                        }
                    }
                }

                // SNI must be a valid hostname — IP-as-SNI breaks TLS cert validation
                // (certs are issued for domains, not IPs). Reject if SNI is missing/IP.
                if (string.IsNullOrWhiteSpace(sni))
                {
                    if (IsIpAddress(host)) return null;  // no SNI + host is IP → unsafe
                    sni = host;                          // host is a domain → safe to use
                }
                else if (IsIpAddress(sni))
                {
                    return null;                         // explicit SNI is an IP → unsafe
                }

                return new ServerItem
                {
                    host = host,
                    port = port,
                    uuid = uuid,
                    sni = sni,
                    username = string.IsNullOrWhiteSpace(label) ? "" : label,
                    name = serverName,
                    security = security,
                    publicKey = publicKey,
                    shortId = shortId,
                    fingerprint = fingerprint,
                    flow = flow
                };
            }
            catch
            {
                return null;
            }
        }

        /// <summary>
        /// True if value parses as an IPv4/IPv6 literal (e.g. "1.2.3.4", "::1").
        /// Hostnames like "example.com" return false.
        /// </summary>
        private static bool IsIpAddress(string? value)
        {
            if (string.IsNullOrWhiteSpace(value)) return false;
            return IPAddress.TryParse(value, out _);
        }

        private void SaveSession()
        {
            try
            {
                var directory = Path.GetDirectoryName(_sessionFilePath);
                if (!string.IsNullOrEmpty(directory) && !Directory.Exists(directory))
                    Directory.CreateDirectory(directory);

                var sessionData = new SessionData
                {
                    Username = Username,
                    SelectedApps = new List<string>(SelectedApps)
                };

                var json = JsonSerializer.Serialize(sessionData, new JsonSerializerOptions { WriteIndented = true });
                File.WriteAllText(_sessionFilePath, json);
            }
            catch { }
        }

        private void LoadSession()
        {
            try
            {
                if (!File.Exists(_sessionFilePath)) return;

                var json = File.ReadAllText(_sessionFilePath);
                var sessionData = JsonSerializer.Deserialize<SessionData>(json);

                if (sessionData != null)
                {
                    Username = sessionData.Username ?? "";

                    if (sessionData.SelectedApps != null)
                    {
                        foreach (var app in sessionData.SelectedApps)
                            SelectedApps.Add(app);
                    }
                }
            }
            catch { }
        }

        private class SessionData
        {
            public string Username { get; set; } = "";
            public List<string>? SelectedApps { get; set; }
        }
    }
}
