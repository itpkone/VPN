import AppKit
import Network
import SwiftUI

@MainActor
final class ProxySession: ObservableObject {
    @Published var language = AppLanguage(rawValue: UserDefaults.standard.string(forKey: "appLanguage") ?? "") ?? .english {
        didSet { UserDefaults.standard.set(language.rawValue, forKey: "appLanguage") }
    }
    @Published var username = "ITLUCA"
    @Published var otp = ""
    @Published var needsOTP = false
    @Published private(set) var enrollmentURI: String?
    @Published var showsProxySettings = false
    @Published private(set) var connectedAt: Date?
    @Published private(set) var status = "Disconnected"
    @Published private(set) var active = false
    @Published private(set) var ready = false

    @Published private(set) var downloadRate: Double?
    @Published private(set) var uploadRate: Double?
    private var trafficTask: Task<Void, Never>?
    private var operation: Task<Void, Never>?
    private var process: Process?
    private var generation = UUID()

    private let systemProxy = SystemProxy()

    init() {
        do { try systemProxy.restore() } catch { status = error.localizedDescription }
    }

    func connect() {
        let accountName = username.trimmingCharacters(in: .whitespacesAndNewlines)
        let code = otp.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !active, !accountName.isEmpty else { return }
        if !code.isEmpty && (code.utf8.count != 6 || !code.utf8.allSatisfy({ (48...57).contains($0) })) {
            status = "Enter a six-digit authenticator code."
            needsOTP = true
            return
        }

        needsOTP = false
        active = true
        status = "Checking account…"
        let id = generation
        let api = ProxyAPI()
        let statsSecret = UUID().uuidString
        operation = Task { [self] in
            do {
                try await ClientUpdate.check()
                try Task.checkCancellation()
                let executable = try SingBox.executable()
                let account = try await api.check(username: accountName, otp: code, manual: true)
                try Task.checkCancellation()
                otp = ""
                let profile = try account.profile()
                enrollmentURI = nil
                let config = try SingBox.configuration(profile: profile, statsSecret: statsSecret)
                status = "Starting local proxy…"
                guard await !Self.listenerResponds() else {
                    throw ProxyError("Port \(SingBox.port) is already in use.")
                }
                try Task.checkCancellation()
                process = try SingBox.start(executable: executable, config: config) { [weak self] exitCode in
                    Task { @MainActor in
                        guard let self, self.generation == id else { return }
                        self.stop("sing-box exited (\(exitCode)).")
                    }
                }
                var listening = false
                for _ in 0..<12 {
                    try Task.checkCancellation()
                    if await Self.listenerResponds() {
                        listening = true
                        break
                    }
                    try await Task.sleep(for: .milliseconds(200))
                }
                try Task.checkCancellation()
                guard listening, process?.isRunning == true else {
                    throw ProxyError("The local proxy could not start.")
                }
                status = "Checking VPN connection…"
                try await SystemProxy.verifyTunnel()
                try Task.checkCancellation()
                try systemProxy.enable()
                connectedAt = Date()
                ready = true
                status = "Local proxy ready"
                trackTraffic(secret: statsSecret)

                while true {
                    try await Task.sleep(for: .seconds(30))
                    let currentAccount = try await api.check(username: accountName)
                    try Task.checkCancellation()
                    let currentProfile: String
                    do {
                        currentProfile = try currentAccount.profile()
                    } catch is ProxyAPI.OTPChallenge {
                        throw ProxyError("Sign-in expired. Connect again to enter a new code.")
                    }
                    guard try SingBox.configuration(profile: currentProfile, statsSecret: statsSecret) == config else {
                        throw ProxyError("Your proxy settings changed. Connect again to apply them.")
                    }
                }
            } catch let challenge as ProxyAPI.OTPChallenge {
                guard generation == id else { return }
                if challenge.enroll {
                    status = "Loading authenticator setup…"
                    do {
                        let uri = try await api.enrollmentURI(username: accountName)
                        try Task.checkCancellation()
                        enrollmentURI = uri
                    } catch {
                        guard generation == id else { return }
                        stop("Could not load authenticator setup. Try again or contact IT.")
                        return
                    }
                }
                stop(challenge.message)
                needsOTP = true
            } catch is CancellationError {
                return
            } catch {
                guard generation == id else { return }
                stop(error.localizedDescription)
            }
        }
    }

    func cancelOTP() {
        needsOTP = false
        otp = ""
        enrollmentURI = nil
        status = "Disconnected"
    }

    func stop(_ message: String = "Disconnected") {
        generation = UUID()
        operation?.cancel()
        operation = nil
        var finalMessage = message
        do { try systemProxy.restore() } catch { finalMessage = error.localizedDescription }
        if let process, process.isRunning { process.terminate() }
        process = nil
        trafficTask?.cancel()
        trafficTask = nil
        downloadRate = nil
        uploadRate = nil
        ready = false
        connectedAt = nil
        active = false
        status = finalMessage
    }

    private func trackTraffic(secret: String) {
        let id = generation
        trafficTask = Task { [weak self] in
            let configuration = URLSessionConfiguration.okProxyDirect()
            configuration.timeoutIntervalForRequest = 2
            configuration.timeoutIntervalForResource = 3
            let session = URLSession(configuration: configuration)
            defer { session.finishTasksAndInvalidate() }
            let clock = ContinuousClock()
            var previous: (TrafficMeter.Totals, ContinuousClock.Instant)?
            while !Task.isCancelled {
                let totals = try? await TrafficMeter.read(secret: secret, session: session)
                guard let self, self.generation == id, !Task.isCancelled else { return }
                if let totals {
                    let now = clock.now
                    if let (last, time) = previous {
                        let elapsed = time.duration(to: now).components
                        let seconds = max(0.001, Double(elapsed.seconds) + Double(elapsed.attoseconds) / 1e18)
                        self.downloadRate = Double(max(0, totals.downloadTotal - last.downloadTotal)) / seconds
                        self.uploadRate = Double(max(0, totals.uploadTotal - last.uploadTotal)) / seconds
                    }
                    previous = (totals, now)
                } else {
                    previous = nil
                    self.downloadRate = nil
                    self.uploadRate = nil
                }
                do { try await Task.sleep(for: .seconds(1)) } catch { return }
            }
        }
    }

    private static func listenerResponds() async -> Bool {
        await withCheckedContinuation { continuation in
            let connection = NWConnection(
                host: NWEndpoint.Host(SingBox.host),
                port: NWEndpoint.Port(rawValue: UInt16(SingBox.port))!,
                using: .tcp
            )
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    connection.stateUpdateHandler = nil
                    connection.cancel()
                    continuation.resume(returning: true)
                case .failed, .waiting, .cancelled:
                    connection.stateUpdateHandler = nil
                    connection.cancel()
                    continuation.resume(returning: false)
                default:
                    break
                }
            }
            connection.start(queue: DispatchQueue(label: "OKProxy.listener"))
        }
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let session = ProxySession()

    func applicationWillTerminate(_ notification: Notification) {
        session.stop()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }
}

@main
struct OKProxyApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    var body: some Scene {
        Window("OKProxy", id: "connection") {
            ConnectionView(session: delegate.session)
        }
        .windowResizability(.contentSize)
    }
}
