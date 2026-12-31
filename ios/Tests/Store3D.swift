import SwiftUI
import UIKit

// Simulator-only target. It has the real Dashboard, but no portal or account.
@main
final class Store3D: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = StoreScene.self
        return configuration
    }
}

final class StoreScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var started = false
    private enum Failure: Error { case missingTranslation, missingRoom, incompleteScreen }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.overrideUserInterfaceStyle = .dark
        window.rootViewController = UIViewController()
        self.window = window
        window.makeKeyAndVisible()
    }

    // The four fictional rooms, door openings and dock from web-demo-api.js.
    private func sample(_ language: SweepLanguage) throws -> FloorFrame {
        func box(_ x: Int, _ y: Int, _ w: Int, _ h: Int) -> [[Int]] {
            [[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]
        }
        let centres = [(2400,1800), (7200,1800), (7200,5400), (2400,5400)]
        let names = ["Living room", "Kitchen", "Study", "Bedroom"]
        var rooms: [[String: Any]] = []
        for (key, (x, y)) in zip(names, centres) {
            let name = language(key)
            guard language == .en || name != key else { throw Failure.missingTranslation }
            rooms.append(["name": name, "area": 17.28,
                          "anchor": ["x": x, "y": y, "width": 4800],
                          "points": box(x-2400, y-1800, 4800, 3600)])
        }
        let walls: [[[Int]]] = [
            box(0,0,9600,7200), [[4800,0],[4800,1200]], [[4800,2400],[4800,4800]],
            [[4800,6000],[4800,7200]], [[0,3600],[1800,3600]], [[3000,3600],[6600,3600]],
            [[7800,3600],[9600,3600]]
        ]
        let fixture: [String: Any] = [
            "floorVersion": 1, "mapState": "ready", "statusAgeMs": 0, "state": "Charging",
            "location": ["x": 400, "y": 1800, "age": 0], "battery": 73, "rooms": rooms, "walls": walls
        ]
        let data = try JSONSerialization.data(withJSONObject: fixture)
        return try JSONDecoder().decode(FloorFrame.self, from: data)
    }

    // A successful PNG encoding alone cannot tell whether SwiftUI drew its Canvas.
    private func checkRooms(_ image: CGImage) throws {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let info = CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue
        let palette = Finish.cloud.palette(.dark)
        let probe = CGContext(data: nil, width: 200, height: 200, bitsPerComponent: 8,
                              bytesPerRow: 800, space: space, bitmapInfo: info)!
        probe.draw(image, in: CGRect(x: 0, y: 0, width: 200, height: 200))
        let pixels = probe.data!.assumingMemoryBound(to: UInt8.self)
        var centres: [Int] = []
        for colour in [palette.currentRoom] + Array(palette.rooms[1...3]) {
            let rgb = UIColor(colour).cgColor.converted(to: space, intent: .defaultIntent, options: nil)!
            let channels = rgb.components!.prefix(3).map { Int(($0 * 255).rounded()) }
            var matches = 0, totalX = 0
            for i in stride(from: 0, to: 200 * 800, by: 4) {
                if abs(Int(pixels[i]) - channels[0]) < 6 &&
                   abs(Int(pixels[i+1]) - channels[1]) < 6 &&
                   abs(Int(pixels[i+2]) - channels[2]) < 6 {
                    matches += 1
                    totalX += (i / 4) % 200
                }
            }
            guard matches > 200 else { throw Failure.missingRoom }
            centres.append(totalX / matches)
        }
        // The flat view uses the same palette. Only the rotated view places
        // the living room visibly to the right of the bedroom on this floor.
        guard centres[0] - centres[3] > 7 else { throw Failure.incompleteScreen }
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        guard !started, let window else { return }
        started = true
        Task { @MainActor in
            let output = URL.documentsDirectory
            do {
                for language in SweepLanguage.allCases {
                    let dashboard = Dashboard(storeSample: try sample(language))
                        .environment(\.sweepLanguage, language)
                        .environment(\.locale, language.locale)
                        .environment(\.colorScheme, .dark)
                        .environment(\.dynamicTypeSize, .large)
                    let screen = UIHostingController(rootView: dashboard)
                    window.rootViewController = screen
                    screen.view.layoutIfNeeded()
                    try await Task.sleep(nanoseconds: 750_000_000)
                    guard scene.activationState == .foregroundActive else { throw Failure.incompleteScreen }
                    let format = UIGraphicsImageRendererFormat()
                    format.scale = window.screen.scale
                    format.opaque = true
                    format.preferredRange = .standard
                    let renderer = UIGraphicsImageRenderer(size: window.bounds.size, format: format)
                    let shot = renderer.image { _ in
                        screen.view.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
                    }
                    guard let image = shot.cgImage, let png = shot.pngData() else { throw Failure.incompleteScreen }
                    try checkRooms(image)
                    try png.write(to: output.appending(path: language.rawValue + ".png"), options: .atomic)
                }
                try "ok".write(to: output.appending(path: "done"), atomically: true, encoding: .utf8)
            } catch {
                try? String(describing: error).write(to: output.appending(path: "error"), atomically: true, encoding: .utf8)
            }
        }
    }
}
