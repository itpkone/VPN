import AppKit
import CoreImage
import SwiftUI

struct ConnectionView: View {
    @ObservedObject var session: ProxySession
    @FocusState private var usernameFocused: Bool

    private let amber = Color(red: 1, green: 0.66, blue: 0.18)
    private let card = Color(red: 0.085, green: 0.12, blue: 0.18)
    private let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"

    var body: some View {
        VStack(spacing: 12) {
            header
            usernameCard
            status
            timer
            power
            transferRow
        }
        .padding(18)
        .frame(width: 380)
        .background(
            LinearGradient(colors: [Color(red: 0.045, green: 0.065, blue: 0.105), card, Color(red: 0.035, green: 0.055, blue: 0.09)],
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
                .background(Color.black.opacity(0.24), in: RoundedRectangle(cornerRadius: 9))
                .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(usernameFocused ? amber : Color.white.opacity(0.12)))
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
                .font(.system(size: 24, weight: .medium, design: .rounded).monospacedDigit())
                .accessibilityLabel(t("Connection time"))
                .accessibilityValue("\(seconds) seconds")
        }
    }

    private var power: some View {
        ZStack {
            Circle().strokeBorder(session.ready ? amber.opacity(0.45) : Color.white.opacity(0.12), lineWidth: 1.5)
                .frame(width: 144, height: 144)
            Button(action: performPowerAction) {
                ZStack {
                    Circle().fill(RadialGradient(
                        colors: session.ready ? [.mint, Color(red: 0.02, green: 0.38, blue: 0.32)] :
                            [Color(red: 0.24, green: 0.32, blue: 0.43), card],
                        center: .init(x: 0.38, y: 0.34), startRadius: 3, endRadius: 94
                    ))
                    Image(systemName: "power")
                        .font(.system(size: 39, weight: .medium))
                        .foregroundStyle(.white)
                }
                .frame(width: 126, height: 126)
                .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t(session.ready ? "Disconnect" : session.active ? "Cancel connection" : "Connect"))
        }
        .frame(maxWidth: .infinity)
        .frame(height: 218)
        .background {
            GeometryReader { bounds in
                if let url = Bundle.main.url(forResource: "world_map", withExtension: "png"),
                   let image = NSImage(contentsOf: url) {
                    Image(nsImage: image)
                        .resizable()
                        .scaledToFill()
                        .frame(width: bounds.size.width, height: bounds.size.height)
                        .clipped()
                        .mask(EllipticalGradient(stops: [
                            .init(color: .white, location: 0),
                            .init(color: .white, location: 0.55),
                            .init(color: .clear, location: 1)
                        ], endRadiusFraction: 0.5))
                        .opacity(0.8)
                        .accessibilityHidden(true)
                }
            }
        }
        .clipped()
    }

    private var transferRow: some View {
        HStack {
            transfer(symbol: "arrow.down.to.line", label: "Download", rate: session.downloadRate)
            Spacer()
            transfer(symbol: "arrow.up.to.line", label: "Upload", rate: session.uploadRate)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 14)
        .background(card, in: RoundedRectangle(cornerRadius: 16))
        .overlay(Rectangle().fill(Color.white.opacity(0.12)).frame(width: 1, height: 26))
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
