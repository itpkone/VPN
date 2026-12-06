using System.Collections.Generic;
using System.Linq;
using MyProxyApp.Gui.Models;
using Newtonsoft.Json.Linq;

namespace MyProxyApp.Gui.Services
{
    /// <summary>
    /// Builds a sing-box JSON config from a ServerItem + selected apps list.
    ///
    /// Two routing modes:
    ///   Full tunnel (no app selected):   route.final = "vless-out"
    ///   Split tunneling (apps selected): route.final = "direct",
    ///                                    process_name rule → "vless-out" for selected apps only
    ///
    /// The config always adds:
    ///   - DNS-over-VLESS (no ISP DNS leak)
    ///   - LAN bypass (ip_is_private → direct)
    ///   - BE_PROXY domain bypass (screenshot upload goes direct, doesn't loop through tunnel)
    ///
    /// TUN inbound captures all traffic at L3 with strict_route so nothing leaks
    /// around the tunnel while sing-box is alive. On sing-box exit the wintun
    /// interface is torn down; system routes fall back to default adapter. Our
    /// watchdog handles detecting crashes.
    /// </summary>
    public static class SingBoxConfig
    {
        // Fixed TUN interface name — one adapter reused across sessions.
        // Stale adapter from previous crash is removed via PowerShell
        // Remove-NetAdapter in SingBoxService.RemoveStaleWintunAdapter().
        public const string TunInterfaceName = "OKProxy-TUN";
        public const string TunAddress = "172.19.0.1/30";

        // TUN MTU 1420 (not 1500) leaves headroom for VLESS+TLS+TCP/IP headers
        // so outer packets stay under the ~1420 effective PMTU that mobile
        // carriers (4G/5G) expose after their PPP/GRE tunnel overhead. With
        // MTU 1500, large packets either fragment or trigger PMTU discovery —
        // and many carriers silently drop ICMP "fragmentation needed" → PMTU
        // black hole → stalled web page loads on mobile hotspot.
        // 1420 is safe on wired/WiFi too (small per-connection overhead that
        // TCP MSS clamping absorbs transparently).
        public const int TunMtu = 1420;

        /// <summary>
        /// Build a sing-box config JSON. Returns pretty-printed string.
        /// </summary>
        public static string Build(ServerItem server, IEnumerable<string> selectedApps, string beProxyDomain)
        {
            var apps = (selectedApps ?? System.Array.Empty<string>())
                .Select(a => a?.Trim() ?? "")
                .Where(a => a.Length > 0)
                .Distinct()
                .ToList();

            bool splitMode = apps.Count > 0;
            var sni = string.IsNullOrWhiteSpace(server.sni) ? server.host : server.sni;

            // REALITY vs plain TLS. REALITY makes the handshake look like a real
            // visit to `sni` (e.g. www.bing.com) so ISPs/DPI can't fingerprint the
            // tunnel as a VPN. Both the tls block and the outbound flow differ.
            bool isReality = string.Equals(server.security, "reality", System.StringComparison.OrdinalIgnoreCase);
            JObject tlsBlock;
            string flowVal;
            if (isReality)
            {
                flowVal = string.IsNullOrWhiteSpace(server.flow) ? "xtls-rprx-vision" : server.flow;
                tlsBlock = new JObject
                {
                    ["enabled"] = true,
                    ["server_name"] = sni,
                    ["utls"] = new JObject
                    {
                        ["enabled"] = true,
                        ["fingerprint"] = string.IsNullOrWhiteSpace(server.fingerprint) ? "chrome" : server.fingerprint,
                    },
                    ["reality"] = new JObject
                    {
                        ["enabled"] = true,
                        ["public_key"] = server.publicKey,
                        ["short_id"] = server.shortId,
                    },
                };
            }
            else
            {
                flowVal = "";
                tlsBlock = new JObject
                {
                    ["enabled"] = true,
                    ["server_name"] = sni,
                    ["insecure"] = false,
                    ["alpn"] = new JArray("h2", "http/1.1"),
                };
            }

            var config = new JObject
            {
                ["log"] = new JObject
                {
                    ["level"] = "warn",
                    ["timestamp"] = true,
                },

                // DNS-over-VLESS — queries routed via the proxy, no ISP visibility.
                // Private/loopback domains stay on local resolver to not break LAN.
                //
                // sing-box 1.13+ uses the new DNS schema: {type, tag, server, detour}.
                // Old schema {address} is deprecated and now rejected unless
                // ENABLE_DEPRECATED_LEGACY_DNS_SERVERS=true env is set.
                ["dns"] = new JObject
                {
                    ["servers"] = new JArray
                    {
                        // User DNS queries (hijack-dns) resolve here — via vless-out,
                        // so resolution happens on the Xray server side (no ISP leak).
                        new JObject
                        {
                            ["type"] = "udp",
                            ["tag"] = "remote",
                            ["server"] = "1.1.1.1",
                            ["detour"] = "vless-out",
                        },
                        // Private/loopback domains (LAN hostnames, internal services)
                        // use Windows system resolver so mDNS and hosts-file entries
                        // still work while the tunnel is up.
                        new JObject
                        {
                            ["type"] = "local",
                            ["tag"] = "local",
                        },
                        // Bootstrap — used ONLY for resolving vless-out's server
                        // hostname (xray-*.route-node.com) before the tunnel is up.
                        // No `detour` → sing-box dials 1.1.1.1:53 directly via the
                        // physical NIC (per sing-box UDP DNS docs: "dialer just like
                        // outbound, equivalent to using an empty direct outbound").
                        //
                        // Why this exists: `default_domain_resolver: "local"` used
                        // to resolve the VLESS server hostname, which went through
                        // the Windows system resolver → ISP DNS. On many Thai
                        // ISPs (True, AIS, 3BB, NT) the advertised IPv6 DNS is
                        // unreachable but prioritised by Windows — queries sit in
                        // a 10s timeout → VLESS dial fails → tunnel never comes up,
                        // and the user sees "connected" in the UI but all DNS
                        // through vless-out fails with context deadline exceeded.
                        // Resolving bootstrap hostnames via 1.1.1.1 directly
                        // sidesteps the broken ISP resolver entirely.
                        // Bootstrap dials 1.1.1.1 (an IPv4 literal) over UDP,
                        // so the dial itself never needs DNS or IPv6 — making it
                        // safe even on broken-IPv6 networks. Per-server `strategy`
                        // is NOT a valid field on UDP DNS server in sing-box 1.13
                        // (only type/tag/server/server_port + Dial Fields). The
                        // overall query preference is set by `dns.strategy:
                        // prefer_ipv4` below, which is enough for our use case.
                        new JObject
                        {
                            ["type"] = "udp",
                            ["tag"] = "bootstrap",
                            ["server"] = "1.1.1.1",
                            ["server_port"] = 53,
                        },
                    },
                    ["rules"] = new JArray
                    {
                        // Route LAN-style domains to the Windows system resolver so
                        // mDNS, NetBIOS, and reverse DNS still work while the tunnel
                        // is up. Everything else falls through to the first server
                        // in the list (= "remote", queried over vless-out).
                        //
                        // Replaces the previous `ip_is_private: true → local` rule.
                        // Per sing-box docs, `ip_is_private` is a legacy address
                        // filter that matches against the resolved ANSWER IP
                        // (recommended replacement: `match_response`). In sing-box
                        // 1.13 the practical behaviour was that `local` ended up
                        // serving public-domain queries anyway — confirmed in
                        // production sing-box.log on AIS fibre: 112 dial attempts
                        // to the user's broken AIS IPv6 DNS [2405:9800:a:1::10]:53
                        // for chat.line.biz, discord.com, etc. (all timing out).
                        // domain_suffix is explicit and unambiguous — no reliance
                        // on the deprecated semantics.
                        new JObject
                        {
                            ["domain_suffix"] = new JArray(
                                ".local",      // mDNS / Bonjour (printer.local, etc.)
                                ".lan",        // common SOHO router default suffix
                                ".home",       // common home network suffix
                                ".internal",   // common corporate internal suffix
                                ".corp",       // common corporate internal suffix
                                ".arpa"        // reverse DNS (e.g. 1.0.168.192.in-addr.arpa)
                            ),
                            // sing-box 1.11+ recommends action+server over the
                            // legacy bare `server` key (deprecated).
                            ["action"] = "route",
                            ["server"] = "local",
                        },
                    },
                    ["strategy"] = "prefer_ipv4",
                },

                // TUN inbound — L3 capture of ALL traffic. auto_route adds system
                // routes; strict_route prevents bypass via alternate adapters.
                //
                // sing-box 1.13: `sniff` and `sniff_override_destination` REMOVED
                // from inbound fields — they moved to route rule actions below.
                ["inbounds"] = new JArray
                {
                    new JObject
                    {
                        ["type"] = "tun",
                        ["tag"] = "tun-in",
                        ["interface_name"] = TunInterfaceName,
                        ["address"] = new JArray(TunAddress),
                        ["mtu"] = TunMtu,
                        ["auto_route"] = true,
                        ["strict_route"] = true,
                    },
                },

                // sing-box 1.13: "block" and "dns" outbounds REMOVED.
                // Use route rule actions instead:
                //   { "action": "reject" }      replaces  { "outbound": "block" }
                //   { "action": "hijack-dns" }  replaces  { "outbound": "dns" }
                ["outbounds"] = new JArray
                {
                    new JObject
                    {
                        ["type"] = "vless",
                        ["tag"] = "vless-out",
                        ["server"] = server.host,
                        ["server_port"] = server.port,
                        ["uuid"] = server.uuid,
                        ["flow"] = flowVal,

                        // TCP keepalive — mobile carrier CGNAT kills idle
                        // connections in 30-60s, so ping the carrier's NAT state
                        // every 25s. sing-box default is 5m (300s) which is
                        // useless for 4G/5G users: the connection dies before
                        // the first probe fires, TUN stays up, process stays
                        // alive, but traffic silently fails → "ต้องปิดเปิดเอง"
                        // for every mobile user. Wired/WiFi users see negligible
                        // overhead (~40 bytes/25s per session).
                        ["tcp_keep_alive"] = "25s",
                        ["tcp_keep_alive_interval"] = "25s",

                        ["tls"] = tlsBlock,
                    },
                    new JObject { ["type"] = "direct", ["tag"] = "direct" },
                },

                ["route"] = BuildRoute(splitMode, apps, beProxyDomain),
            };

            return config.ToString(Newtonsoft.Json.Formatting.Indented);
        }

        private static JObject BuildRoute(bool splitMode, List<string> apps, string beProxyDomain)
        {
            // sing-box 1.12+ requires explicit resolver for outbounds dialing by
            // domain. Without this, startup fails with
            // ENABLE_DEPRECATED_MISSING_DOMAIN_RESOLVER.
            //
            // Use "local" (system DNS) so we can resolve the VLESS server's
            // hostname BEFORE the tunnel is up (chicken-and-egg: can't resolve
            // via vless-out when vless-out isn't connected yet).
            // User traffic DNS is separately hijacked via route rule below,
            // and those queries go through the "remote" DNS server (over VLESS).

            var rules = new JArray
            {
                // Sniff first (protocol detection) — replaces deprecated inbound.sniff field.
                // Must run before protocol/domain-matching rules so they see the sniffed info.
                new JObject
                {
                    ["inbound"] = "tun-in",
                    ["action"] = "sniff",
                },
                // DNS hijack — sing-box 1.13 uses action=hijack-dns (was "dns" outbound)
                new JObject
                {
                    ["protocol"] = "dns",
                    ["action"] = "hijack-dns",
                },
                // LAN traffic stays direct
                new JObject
                {
                    ["ip_is_private"] = true,
                    ["outbound"] = "direct",
                },
            };

            // BE_PROXY must go direct — screenshot upload bypasses the tunnel so
            // uploads don't loop through the VLESS server (and so BE still sees
            // the user's real IP for geo logs if needed).
            if (!string.IsNullOrWhiteSpace(beProxyDomain))
            {
                rules.Add(new JObject
                {
                    ["domain_suffix"] = new JArray(beProxyDomain),
                    ["outbound"] = "direct",
                });
            }

            // Split-tunneling: only selected processes go through VLESS.
            if (splitMode)
            {
                rules.Add(new JObject
                {
                    ["process_name"] = new JArray(apps.Select(a => (JToken)a)),
                    ["outbound"] = "vless-out",
                });
            }

            var route = new JObject
            {
                ["rules"] = rules,
                // Full tunnel → default=vless | Split mode → default=direct (apps
                // matched by the process_name rule above go through VLESS).
                ["final"] = splitMode ? "direct" : "vless-out",
                ["auto_detect_interface"] = true,
                // Default resolver for any outbound that dials by domain — used
                // to resolve vless-out's server hostname BEFORE the tunnel is up.
                //
                // "bootstrap" = UDP query to 1.1.1.1 direct via physical NIC,
                // bypassing Windows system DNS. This avoids the failure mode
                // seen on many Thai ISPs (True, AIS, 3BB, NT) where the
                // advertised IPv6 DNS is unreachable but Windows picks it first,
                // causing a 10s timeout on every VLESS dial attempt — the
                // tunnel never comes up and the user's DNS (which routes through
                // vless-out) fails for the entire session. Confirmed from
                // production sing-box.log on both True and AIS home fibre users.
                ["default_domain_resolver"] = "bootstrap",
            };

            return route;
        }

        /// <summary>
        /// Extract the BE_PROXY domain from AppConfig.BeProxyUrl — used by the
        /// bypass rule so screenshot uploads don't loop through the tunnel.
        /// </summary>
        public static string ExtractBeProxyDomain(string url)
        {
            if (string.IsNullOrWhiteSpace(url)) return "";
            try
            {
                var u = new System.Uri(url);
                return u.Host; // "ok-proxy-v2-n.route-node.com"
            }
            catch
            {
                return "";
            }
        }
    }
}
