import Darwin
import Foundation

enum SingBox {
    static let host = "127.0.0.1"
    static let port = 2080
    static let statsPort = 2081

    static func executable() throws -> URL {
        if let bundled = Bundle.main.url(forAuxiliaryExecutable: "sing-box"),
           FileManager.default.isExecutableFile(atPath: bundled.path) { return bundled }
        for path in ["/opt/homebrew/bin/sing-box", "/usr/local/bin/sing-box"] {
            if FileManager.default.isExecutableFile(atPath: path) { return URL(fileURLWithPath: path) }
        }
        throw ProxyError("sing-box is required. Install it with brew install sing-box.")
    }

    static func configuration(profile: String, statsSecret: String) throws -> Data {
        let unsupported = ProxyError("The server returned an unsupported VLESS profile.")
        guard let url = URLComponents(string: profile), url.scheme?.lowercased() == "vless",
              let server = url.host, !server.isEmpty, let port = url.port, (1...65535).contains(port),
              let user = url.user, UUID(uuidString: user) != nil, url.password == nil else { throw unsupported }

        func parameter(_ name: String) -> String? {
            url.queryItems?.first(where: { $0.name == name })?.value
        }
        guard (parameter("type") ?? "tcp") == "tcp",
              (parameter("encryption") ?? "none") == "none" else { throw unsupported }
        var tls: [String: Any] = ["enabled": true, "server_name": parameter("sni") ?? server]
        var outbound: [String: Any] = [
            "type": "vless", "tag": "okproxy", "server": server, "server_port": port, "uuid": user
        ]
        switch parameter("security") {
        case "tls":
            if let flow = parameter("flow"), !flow.isEmpty { outbound["flow"] = flow }
        case "reality":
            guard let key = parameter("pbk"), !key.isEmpty else { throw unsupported }
            tls["utls"] = ["enabled": true, "fingerprint": parameter("fp") ?? "chrome"]
            tls["reality"] = ["enabled": true, "public_key": key, "short_id": parameter("sid") ?? ""]
            outbound["flow"] = parameter("flow") ?? "xtls-rprx-vision"
        default:
            throw unsupported
        }
        outbound["tls"] = tls
        return try JSONSerialization.data(withJSONObject: [
            "log": ["disabled": true],
            "inbounds": [["type": "mixed", "listen": host, "listen_port": self.port]],
            "outbounds": [outbound],
            "route": ["final": "okproxy"],
            "experimental": ["clash_api": [
                "external_controller": "\(host):\(statsPort)",
                "secret": statsSecret
            ]]
        ], options: [.sortedKeys])
    }

    static func start(executable: URL, config: Data, onExit: @escaping @Sendable (Int32) -> Void) throws -> Process {
        let process = Process()
        let input = Pipe()
        process.executableURL = executable
        process.arguments = ["run", "-c", "/dev/stdin"]
        process.standardInput = input
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { onExit($0.terminationStatus) }
        guard fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1) != -1 else {
            throw ProxyError("Could not prepare the sing-box configuration pipe.")
        }
        try process.run()
        do {
            try input.fileHandleForWriting.write(contentsOf: config)
            try input.fileHandleForWriting.close()
        } catch {
            if process.isRunning { process.terminate() }
            throw ProxyError("Could not send settings to sing-box.")
        }
        return process
    }
}
