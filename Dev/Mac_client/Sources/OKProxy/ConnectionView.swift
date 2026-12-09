import AppKit
import CoreImage
import SwiftUI

struct ConnectionView: View {
    @ObservedObject var session: ProxySession
    @FocusState private var usernameFocused: Bool

    private let amber = Color(red: 1, green: 0.66, blue: 0.18)
    private let card = Color(white: 0.15)
    private let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"

    var body: some View {
        VStack(spacing: 12) {
            header
            usernameCard
            status
            timer
            power
            transferRow
            proxySettings
            Text("PKONE Proxy v\(version)")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
        .padding(14)
        .frame(width: 360)
        .background(
            LinearGradient(colors: [Color(white: 0.095), Color(white: 0.13), Color(white: 0.085)],
                           startPoint: .top, endPoint: .bottom)
        )
        .preferredColorScheme(.dark)
        .sheet(isPresented: Binding(
            get: { session.needsOTP },
            set: { if !$0 && !session.active { session.cancelOTP() } }
        )) {
            VStack(alignment: .leading, spacing: 14) {
                Text(t("Authenticator code")).font(.headline)
                if let uri = session.enrollmentURI {
                    Text(t("In Google Authenticator, tap +, choose Scan a QR code, and scan this code."))
                        .foregroundStyle(.secondary)
                    if let image = qrImage(uri) {
                        Image(nsImage: image)
                            .interpolation(.none)
                            .resizable()
                            .frame(width: 172, height: 172)
                            .padding(12)
                            .background(.white)
                            .frame(maxWidth: .infinity)
                            .accessibilityLabel("PKONE Proxy authenticator setup QR code")
                    }
                } else {
                    Text(t("Open your authenticator app and find the six-digit code for your PKONE Proxy account."))
                        .foregroundStyle(.secondary)
                }
                Text(t(session.status)).font(.callout)
                SecureField(t("Six-digit code"), text: $session.otp)
                    .textFieldStyle(.roundedBorder)
                HStack {
                    Spacer()
                    Button(t("Cancel"), role: .cancel) { session.cancelOTP() }
                    Button(t("Continue")) { session.connect() }
                        .keyboardShortcut(.defaultAction)
                        .disabled(session.otp.utf8.count != 6 || !session.otp.utf8.allSatisfy { (48...57).contains($0) })
                }
            }
            .padding(22)
            .frame(width: 310)
        }
        .sheet(isPresented: $session.showsProxySettings) {
            VStack(alignment: .leading, spacing: 14) {
                Text(t("Browser and app setup")).font(.headline)
                Text("Chrome")
                    .font(.subheadline.weight(.semibold))
                Text(t("Open the OKProxy extension in the Chrome profile you want to use. Choose Enable OKProxy when the local proxy is ready."))
                Divider()
                Text(t("Other browsers and apps"))
                    .font(.subheadline.weight(.semibold))
                Text(t("Enter this address in the app’s proxy settings."))
                Text("HTTP or SOCKS5 · \(SingBox.host):\(String(SingBox.port))")
                    .font(.system(.callout, design: .monospaced))
                    .textSelection(.enabled)
                Button(t("Done")) { session.showsProxySettings = false }
                    .keyboardShortcut(.defaultAction)
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
            .padding(22)
            .frame(width: 310)
        }
    }

    private func qrImage(_ uri: String) -> NSImage? {
        guard let filter = CIFilter(name: "CIQRCodeGenerator", parameters: ["inputMessage": Data(uri.utf8)]),
              let output = filter.outputImage,
              let image = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return NSImage(cgImage: image, size: .zero)
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline, spacing: 7) {
            Text("PKONE Proxy")
                .font(.system(size: 25, weight: .bold))
                .foregroundStyle(amber)
            Text("v\(version)")
                .font(.caption2)
                .foregroundStyle(.secondary)
            Spacer()
            Menu {
                ForEach(AppLanguage.allCases, id: \.self) { language in
                    Button(language.name) { session.language = language }
                }
            } label: {
                Text(session.language.label)
                    .font(.caption.weight(.medium))
            }
            .menuStyle(.borderlessButton)
            .fixedSize()
        }
    }

    private var usernameCard: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(t("Username")).font(.caption).foregroundStyle(.secondary)
            TextField(t("Enter username"), text: $session.username)
                .accessibilityLabel(t("Username"))
                .textFieldStyle(.plain)
                .focused($usernameFocused)
                .disabled(session.active)
                .onSubmit(performPowerAction)
                .padding(9)
                .background(Color(white: 0.18))
                .overlay(Rectangle().strokeBorder(Color.white.opacity(0.09)))
        }
        .padding(13)
        .background(card, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color.white.opacity(0.06)))
    }

    private var status: some View {
        let tint: Color = session.ready ? .green : session.active ? amber :
            session.status == "Disconnected" ? .secondary : .red
        return HStack(spacing: 6) {
            Circle().fill(tint).frame(width: 7, height: 7)
            Text(t(session.status)).font(.callout.weight(.medium))
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(tint)
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(card, in: Capsule())
    }

    private var timer: some View {
        TimelineView(.periodic(from: .now, by: 1)) { timeline in
            let seconds = session.connectedAt.map { max(0, Int(timeline.date.timeIntervalSince($0))) } ?? 0
            Text(String(format: "%02d:%02d:%02d", seconds / 3600, (seconds / 60) % 60, seconds % 60))
                .font(.system(size: 20).monospacedDigit())
                .accessibilityLabel(t("Connection time"))
                .accessibilityValue("\(seconds) seconds")
        }
    }

    private var power: some View {
        ZStack {
            if let mapURL = Bundle.main.url(forResource: "world_map", withExtension: "png"),
               let mapImage = NSImage(contentsOf: mapURL) {
                Image(nsImage: mapImage)
                    .resizable()
                    .scaledToFill()
                    .opacity(0.3)
                    .accessibilityHidden(true)
            }
            Circle().strokeBorder(Color.white.opacity(0.07), lineWidth: 13)
                .frame(width: 218, height: 218)
            Circle().strokeBorder(session.ready ? amber.opacity(0.45) : Color.white.opacity(0.12), lineWidth: 6)
                .frame(width: 173, height: 173)
            Button(action: performPowerAction) {
                ZStack {
                    Circle().fill(RadialGradient(
                        colors: session.ready ? [amber.opacity(0.65), Color(white: 0.19)] :
                            [Color(white: 0.32), Color(white: 0.17)],
                        center: .init(x: 0.38, y: 0.34), startRadius: 3, endRadius: 94
                    ))
                    Image(systemName: "power")
                        .font(.system(size: 39, weight: .light))
                        .foregroundStyle(.white)
                }
                .frame(width: 148, height: 148)
                .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t(session.ready ? "Disconnect" : session.active ? "Cancel connection" : "Connect"))
        }
        .frame(maxWidth: .infinity)
        .frame(height: 246)
        .clipped()
    }

    private var transferRow: some View {
        HStack {
            transfer(symbol: "arrow.down.to.line", label: "Download", rate: session.downloadRate)
            Spacer()
            transfer(symbol: "arrow.up.to.line", label: "Upload", rate: session.uploadRate)
        }
        .padding(.horizontal, 12)
        .help(t("Traffic through the local OKProxy proxy."))
    }

    private func transfer(symbol: String, label: String, rate: Double?) -> some View {
        Label {
            VStack(alignment: .leading, spacing: 1) {
                Text(rate.map { String(format: "%.1f KB/s", $0 / 1024) } ?? "—")
                    .font(.caption.weight(.semibold)).monospacedDigit()
                Text(t(label)).font(.caption2).foregroundStyle(.secondary)
            }
        } icon: {
            Image(systemName: symbol).foregroundStyle(amber)
        }

    }

    private var proxySettings: some View {
        Button { session.showsProxySettings = true } label: {
            HStack(spacing: 10) {
                Image(systemName: "macwindow.on.rectangle")
                    .foregroundStyle(amber)
                    .frame(width: 30, height: 30)
                    .background(Color(white: 0.10), in: RoundedRectangle(cornerRadius: 8))
                VStack(alignment: .leading, spacing: 3) {
                    Text(t("Browser and app setup")).font(.callout.weight(.semibold))
                    Text(t("Chrome extension or manual setup")).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
            }
            .padding(12)
            .background(card, in: RoundedRectangle(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color.white.opacity(0.06)))
        }
        .buttonStyle(.plain)
    }

    private func t(_ text: String) -> String { session.language.text(text) }

    private func performPowerAction() {
        if session.active {
            session.stop()
        } else if session.username.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            usernameFocused = true
        } else {
            session.connect()
        }
    }
}
