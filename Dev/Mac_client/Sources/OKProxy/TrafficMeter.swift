import Foundation

struct TrafficMeter {
    struct Totals: Decodable {
        let downloadTotal: Int64
        let uploadTotal: Int64
    }

    static func read(secret: String, session: URLSession) async throws -> Totals {
        let url = URL(string: "http://\(SingBox.host):\(SingBox.statsPort)/connections")!
        var request = URLRequest(url: url)
        request.setValue("Bearer \(secret)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            throw ProxyError("Traffic statistics unavailable.")
        }
        return try JSONDecoder().decode(Totals.self, from: data)
    }
}
