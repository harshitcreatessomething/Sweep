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
            appIcon: .asset("AppIcon"),
            accentColor: .presetColor(.blue),
            supportedDeviceFamilies: [.phone, .pad],
            supportedInterfaceOrientations: [.portrait, .landscapeLeft, .landscapeRight],
            additionalInfoPlistContentFilePath: "Launch.plist"
        )
    ],
    targets: [
        .executableTarget(
            name: "SweepApp",
            path: ".",
            exclude: ["Launch.plist"],
            resources: [.process("Assets.xcassets"), .copy("PrivacyInfo.xcprivacy"), .copy("SweepText.json")]
        )
    ]
)
