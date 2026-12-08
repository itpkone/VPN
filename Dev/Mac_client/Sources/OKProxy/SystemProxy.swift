import Foundation
import Security
import SystemConfiguration

/// Changes only the SOCKS fields on the primary network service.
final class SystemProxy {
    private let journal = "systemProxyRestore"
    private let fields: [String: Any] = ["SOCKSEnable": 1, "SOCKSProxy": SingBox.host, "SOCKSPort": SingBox.port]
    private var authorization: AuthorizationRef?

    deinit {
        if let authorization { AuthorizationFree(authorization, []) }
    }

    func enable() throws {
        try restore()
        guard let store = SCDynamicStoreCreate(nil, "OKProxy" as CFString, nil, nil) else {
            throw ProxyError("Could not read the active network service.")
        }
        let service = ["IPv4", "IPv6"].compactMap { family in
            (SCDynamicStoreCopyValue(store, "State:/Network/Global/\(family)" as CFString) as? [String: Any])?["PrimaryService"] as? String
        }.first
        guard let service else { throw ProxyError("No active network service.") }
        try edit(service) { settings in
            let original = settings.filter { fields[$0.key] != nil }
            UserDefaults.standard.set(["service": service, "original": original], forKey: journal)
            settings.merge(fields) { _, new in new }
        }
    }

    func restore() throws {
        guard let record = UserDefaults.standard.dictionary(forKey: journal),
              let service = record["service"] as? String, let original = record["original"] as? [String: Any] else { return }
        try edit(service) { settings in
            guard fields.allSatisfy({ (settings[$0.key] as? NSObject)?.isEqual($0.value) == true }) else { return }
            for key in fields.keys { settings[key] = original[key] }
        }
        UserDefaults.standard.removeObject(forKey: journal)
    }

    private func edit(_ service: String, change: (inout [String: Any]) -> Void) throws {
        if authorization == nil {
            guard AuthorizationCreate(nil, nil, [.interactionAllowed, .extendRights], &authorization) == errAuthorizationSuccess else {
                throw ProxyError("macOS authorization is required to change the system proxy.")
            }
        }
        guard let preferences = SCPreferencesCreateWithAuthorization(nil, "OKProxy" as CFString, nil, authorization),
              SCPreferencesLock(preferences, true) else { throw ProxyError("Could not unlock macOS network settings.") }
        defer { SCPreferencesUnlock(preferences) }
        guard let network = SCNetworkServiceCopy(preferences, service as CFString),
              let proxies = SCNetworkServiceCopyProtocol(network, kSCNetworkProtocolTypeProxies) else {
            throw ProxyError("Could not find the network service’s proxy settings.")
        }
        var settings = SCNetworkProtocolGetConfiguration(proxies) as? [String: Any] ?? [:]
        let before = settings as NSDictionary
        change(&settings)
        guard !before.isEqual(to: settings) else { return }
        guard SCNetworkProtocolSetConfiguration(proxies, settings as CFDictionary),
              SCPreferencesCommitChanges(preferences), SCPreferencesApplyChanges(preferences) else {
            throw ProxyError("macOS could not apply the proxy settings.")
        }
    }

    static func verifyTunnel() async throws {
        try await Task.detached {
            let probe = Process()
            probe.executableURL = URL(fileURLWithPath: "/usr/bin/curl")
            probe.arguments = ["-q", "--silent", "--fail", "--max-time", "10", "--noproxy", "",
                               "--proxy", "socks5h://\(SingBox.host):\(SingBox.port)", "--output", "/dev/null",
                               ProxyAPI.baseURL.appendingPathComponent("health/ready").absoluteString]
            try probe.run()
            probe.waitUntilExit()
            guard probe.terminationStatus == 0 else {
                throw ProxyError("The local proxy started, but the VPN connection check failed.")
            }
        }.value
    }
}
