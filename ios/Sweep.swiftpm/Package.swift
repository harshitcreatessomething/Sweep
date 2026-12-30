// swift-tools-version: 5.9
import PackageDescription
import AppleProductTypes

let package = Package(
    name: "Sweep",
    platforms: [.iOS(.v17)],
    products: [
        .iOSApplication(
            name: "Sweep",
            targets: ["SweepApp"],
            bundleIdentifier: "me.harshitpatel.sweep.preview",
            displayVersion: "0.1",
            bundleVersion: "1",
            appIcon: .placeholder(icon: .home),
            accentColor: .presetColor(.mint),
            supportedDeviceFamilies: [.phone, .pad],
            supportedInterfaceOrientations: [.portrait, .landscapeLeft, .landscapeRight]
        )
    ],
    targets: [.executableTarget(name: "SweepApp", path: ".")]
)
