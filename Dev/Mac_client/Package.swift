// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "OKProxy",
    platforms: [.macOS(.v13)],
    targets: [.executableTarget(name: "OKProxy")]
)
