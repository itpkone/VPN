import AppKit
import CryptoKit
import Foundation
import Security

@MainActor
enum ClientUpdate {
    private struct Envelope: Decodable {
        let Payload: Data
        let Signature: Data
    }

    private struct Release: Decodable {
        let Version: String
        let MinimumVersion: String?
        let Installer: String
        let Sha256: String
        let Size: Int
        let Notes: String?
    }

    private static var minimumSeen: [Int]?
    private static let session = URLSession(configuration: .okProxyDirect())

    static func check() async throws {
        let bundle = Bundle.main
        guard let address = bundle.object(forInfoDictionaryKey: "OKProxyUpdateManifestURL") as? String,
              let url = URL(string: address), url.scheme == "https", url.host != nil,
              let key = bundle.object(forInfoDictionaryKey: "OKProxyUpdatePublicKey") as? String,
              let keyData = Data(base64Encoded: key),
              let version = bundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
              let current = parseVersion(version.split(separator: ".").count == 2 ? version + ".0" : version) else { return }

        do {
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
            request.timeoutInterval = 15
            let (bytes, response) = try await session.bytes(for: request)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200, http.url == url else {
                throw ProxyError("Update feed unavailable.")
            }
            var data = Data()
            for try await byte in bytes {
                guard data.count < 32 * 1024 else { throw ProxyError("Invalid update feed size.") }
                data.append(byte)
            }

            let envelope = try JSONDecoder().decode(Envelope.self, from: data)
            let attributes = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeyClass: kSecAttrKeyClassPublic]
            guard let publicKey = SecKeyCreateWithData(keyData as CFData, attributes as CFDictionary, nil),
                  SecKeyVerifySignature(publicKey, .rsaSignatureMessagePKCS1v15SHA256,
                                        envelope.Payload as CFData, envelope.Signature as CFData, nil) else {
                throw ProxyError("Invalid update signature.")
            }

            let release = try JSONDecoder().decode(Release.self, from: envelope.Payload)
            guard let latest = parseVersion(release.Version) else { throw ProxyError("Invalid release version.") }
            if let value = release.MinimumVersion {
                guard let minimum = parseVersion(value), !latest.lexicographicallyPrecedes(minimum) else {
                    throw ProxyError("Invalid minimum version.")
                }
                if minimumSeen?.lexicographicallyPrecedes(minimum) ?? true { minimumSeen = minimum }
            }

            try Task.checkCancellation()
            if current.lexicographicallyPrecedes(latest) {
                let required = minimumSeen.map { current.lexicographicallyPrecedes($0) } ?? false
                do {
                    try await offerUpdate(release, relativeTo: url, required: required)
                } catch {
                    try Task.checkCancellation()
                    let failure = NSAlert()
                    failure.messageText = "Could not open the update"
                    failure.informativeText = error.localizedDescription
                    failure.runModal()
                }
            }
        } catch {
            try Task.checkCancellation()
        }

        if let minimum = minimumSeen, current.lexicographicallyPrecedes(minimum) {
            throw ProxyError("Update required. Install the latest PKONE Proxy to connect.")
        }
    }

    private static func offerUpdate(_ release: Release, relativeTo url: URL, required: Bool) async throws {
        guard release.Installer.range(of: #"\A[A-Za-z0-9][A-Za-z0-9._-]*\.dmg\z"#, options: .regularExpression) != nil,
              release.Size > 0, release.Size <= 256 * 1024 * 1024,
              let downloadURL = URL(string: release.Installer, relativeTo: url)?.absoluteURL else { return }
        let alert = NSAlert()
        alert.messageText = required ? "PKONE Proxy update required" : "PKONE Proxy update available"
        let version = release.Version.hasSuffix(".0") ? String(release.Version.dropLast(2)) : release.Version
        let prompt = required ? "Install v\(version) before connecting." : "Download v\(version)?"
        alert.informativeText = [prompt, release.Notes, "PKONE Proxy will quit when the disk image opens. Drag the new app to Applications to finish."]
            .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n\n")
        alert.addButton(withTitle: "Download")
        alert.addButton(withTitle: "Later")
        guard alert.runModal() == .alertFirstButtonReturn else { return }

        let (temporaryFile, response) = try await session.download(from: downloadURL)
        defer { try? FileManager.default.removeItem(at: temporaryFile) }
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, http.url == downloadURL,
              try temporaryFile.resourceValues(forKeys: [.fileSizeKey]).fileSize == release.Size else {
            throw ProxyError("Invalid update download.")
        }
        let data = try Data(contentsOf: temporaryFile, options: .mappedIfSafe)
        let checksum = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        guard checksum == release.Sha256.lowercased() else { throw ProxyError("Update checksum mismatch.") }
        try Task.checkCancellation()

        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        let destination = directory.appendingPathComponent(release.Installer)
        try FileManager.default.moveItem(at: temporaryFile, to: destination)
        guard NSWorkspace.shared.open(destination) else {
            throw ProxyError("Open the installer from the Mac download link.")
        }
        NSApp.terminate(nil)
        // Never continue into a connection while termination is pending.
        withUnsafeCurrentTask { $0?.cancel() }
        try Task.checkCancellation()
    }

    private static func parseVersion(_ value: String) -> [Int]? {
        let parts = value.split(separator: ".", omittingEmptySubsequences: false)
        let values = parts.compactMap { Int($0) }
        guard parts.count == 3, values.count == 3, values.allSatisfy({ (0...2147483647).contains($0) }),
              values.map({ String($0) }).joined(separator: ".") == value else { return nil }
        return values
    }
}
