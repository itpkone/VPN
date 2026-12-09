import CFNetwork
import Foundation

struct ProxyError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

extension URLSessionConfiguration {
    static func okProxyDirect() -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        // The local SOCKS listener is unavailable until account checks finish.
        configuration.connectionProxyDictionary = [
            kCFNetworkProxiesSOCKSEnable as String: 0,
            kCFNetworkProxiesHTTPEnable as String: 0,
            kCFNetworkProxiesHTTPSEnable as String: 0,
            kCFNetworkProxiesProxyAutoConfigEnable as String: 0,
            kCFNetworkProxiesProxyAutoDiscoveryEnable as String: 0,
        ]
        return configuration
    }
}

struct ProxyAPI {
    static let baseURL = URL(string: "https://pkoneproxy-api.x1288.site")!
    struct OTPChallenge: LocalizedError {
        let message: String
        let enroll: Bool
        var errorDescription: String? { message }
    }

    struct Account: Decodable {
        let status: Bool
        let user_enabled: Bool?
        let within_hours: Bool?
        let reason: String?
        let url: String?
        let server: String?

        func profile() throws -> String {
            guard status else {
                if user_enabled == false { throw ProxyError("This account is disabled.") }
                if within_hours == false { throw ProxyError("Connection is outside your allowed hours.") }
                throw ProxyError("This account cannot connect right now.")
            }
            if let reason {
                let messages = [
                    "OTP_REQUIRED": "Enter your authenticator code and try again.",
                    "OTP_INVALID": "The authenticator code is invalid.",
                    "OTP_REUSED": "Wait for a fresh authenticator code.",
                    "OTP_LOCKED": "Too many attempts. Try again in a few minutes.",
                    "TOTP_ENROLL": "Scan the setup QR code, then enter your six-digit code.",
                    "DEVICE_MISMATCH": "Ask IT to check the device assigned to your account."
                ]
                let message = messages[reason] ?? "The server declined the connection."
                if ["OTP_REQUIRED", "OTP_INVALID", "OTP_REUSED", "TOTP_ENROLL"].contains(reason) {
                    throw OTPChallenge(message: message, enroll: reason == "TOTP_ENROLL")
                }
                throw ProxyError(message)
            }
            guard let url, !url.isEmpty else { throw ProxyError("No proxy server is available for this account.") }
            return url
        }
    }

    private struct Response<Value: Decodable>: Decodable {
        let status: String
        let data: Value?
    }

    func check(username: String, otp: String? = nil, manual: Bool = false) async throws -> Account {
        let defaults = UserDefaults.standard
        let device = defaults.string(forKey: "deviceId") ?? UUID().uuidString
        defaults.set(device, forKey: "deviceId")
        var query = [URLQueryItem(name: "username", value: username), URLQueryItem(name: "deviceId", value: device)]
        if manual { query.append(URLQueryItem(name: "manual", value: "1")) }
        if let otp, !otp.isEmpty { query.append(URLQueryItem(name: "otp", value: otp)) }
        return try await request(path: "/users/check-user", query: query)
    }

    func enrollmentURI(username: String) async throws -> String {
        struct Enrollment: Decodable { let otpauth: String }
        let setup: Enrollment = try await request(
            path: "/users/totp/enroll",
            query: [URLQueryItem(name: "username", value: username)]
        )
        guard let uri = URLComponents(string: setup.otpauth),
              uri.scheme == "otpauth", uri.host == "totp" else {
            throw ProxyError("The server returned invalid authenticator setup information.")
        }
        return setup.otpauth
    }

    private func request<Value: Decodable>(path: String, query: [URLQueryItem]) async throws -> Value {
        var components = URLComponents(url: Self.baseURL, resolvingAgainstBaseURL: false)!
        components.path = path
        components.queryItems = query
        guard let url = components.url else { throw ProxyError("Could not prepare the sign-in request.") }

        let configuration = URLSessionConfiguration.okProxyDirect()
        configuration.urlCache = nil
        configuration.timeoutIntervalForRequest = 8
        configuration.timeoutIntervalForResource = 12
        let session = URLSession(configuration: configuration)
        defer { session.finishTasksAndInvalidate() }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(from: url)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            try Task.checkCancellation()
            throw ProxyError("Could not reach the PKONE Proxy API.")
        }
        guard let http = response as? HTTPURLResponse else { throw ProxyError("The API returned an invalid response.") }
        guard (200..<300).contains(http.statusCode) else {
            throw ProxyError(http.statusCode == 404 ? "Account not found." : "The API returned HTTP \(http.statusCode).")
        }
        guard let result = try? JSONDecoder().decode(Response<Value>.self, from: data),
              result.status == "success", let account = result.data else {
            throw ProxyError("The API returned an unexpected response.")
        }
        return account
    }
}
