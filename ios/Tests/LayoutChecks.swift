import SwiftUI
import UIKit

// This target has no sign-in, WebKit view, credentials or command transport.
@main
final class LayoutChecks: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = LayoutScene.self
        return configuration
    }
}

// Replay hides private data when inactive. Render it in a real foreground
// simulator scene so the fixture exercises that same code path.
final class LayoutScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var started = false
    private enum Screen: String, CaseIterable { case map, home3D, replay, welcome, empty, disconnected }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIViewController()
        self.window = window
        window.makeKeyAndVisible()
    }

    @ViewBuilder
    private func fixture(_ kind: Screen, frame: FloorFrame, replay: RunReplay, phase: ScenePhase, language: SweepLanguage) -> some View {
        switch kind {
        case .map, .welcome, .empty, .disconnected:
            Home(sample: kind == .welcome ? nil : frame, disconnected: kind == .disconnected, language: language)
        case .home3D: Home3D(frame: frame, date: frame.received)
        case .replay: RunReplayView(frame: frame, replay: replay, phase: phase)
        }
    }

    // The large-text layout may put the controls below the fold. Exercise the
    // scrollable content rather than reducing the button's visibility threshold.
    private func revealControls(in view: UIView, replay: Bool) {
        if let scroll = view as? UIScrollView {
            let end = scroll.contentSize.height - scroll.bounds.height + scroll.adjustedContentInset.bottom
            if end > scroll.contentOffset.y {
                // The replay button precedes several paragraphs of explanatory text.
                let target = replay ? min(end, 240) : end
                scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: target), animated: false)
                scroll.layoutIfNeeded()
            }
        }
        for child in view.subviews { revealControls(in: child, replay: replay) }
    }

    private func paint(in view: UIView, dark: Bool, kind: Screen) -> (room: Int, action: Int, detail: Int) {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let image = UIGraphicsImageRenderer(size: view.bounds.size, format: format).image { _ in
            view.drawHierarchy(in: view.bounds, afterScreenUpdates: true)
        }
        let w = Int(view.bounds.width), h = Int(view.bounds.height)
        var bytes = [UInt8](repeating: 0, count: w*h*4)
        bytes.withUnsafeMutableBytes { buffer in
            let ctx = CGContext(data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8,
                                bytesPerRow: w*4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
            ctx.draw(image.cgImage!, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        // Pixel references stay independent of the app's colour definitions.
        // A disconnected display keeps the floor but clears its room highlight.
        let fill = kind == .disconnected ? (dark ? (36,60,97) : (183,210,252)) :
                                           (dark ? (36,87,149) : (151,191,255))
        let button = dark ? (156,189,255) : (36,85,219)
        let canvas = dark ? (16,25,41) : (240,244,251)
        let wall = dark ? (239,245,255) : (20,31,54)
        let reference = kind == .home3D ? wall : canvas
        var room = 0, action = 0, detail = 0
        var streak = 0
        for i in stride(from: 0, to: bytes.count, by: 4) {
            let r = Int(bytes[i]), g = Int(bytes[i+1]), b = Int(bytes[i+2])
            if kind == .welcome {
                // Count only long spans of the Continue button, never small glyphs.
                if i % (4*w) == 0 { streak = 0 }
                streak = b > r + 80 && b > g + 40 ? streak + 1 : 0
                if streak > 60 { action += 1 }
                if dark ? max(r,g,b) < 48 : min(r,g,b) > 230 { detail += 1 }
                continue
            }
            if kind == .replay {
                // Count the blue disc's short horizontal rows separately from
                // the wide Play button and the translucent blue room fill.
                if b - r > 10 && b - r < 100 && g > r + 1 && b > g + 2 { room += 1 }
                let blue = b > 180 && r < 80 && g > 55 && b > g + 40
                if blue { streak += 1 }
                if !blue || (i / 4) % w == w - 1 {
                    if (6...14).contains(streak) { detail += streak }
                    if streak >= 32 { action += streak }
                    streak = 0
                }
                continue
            }
            if abs(r-fill.0)<6 && abs(g-fill.1)<6 && abs(b-fill.2)<6 { room += 1 }
            if abs(r-button.0)<6 && abs(g-button.1)<6 && abs(b-button.2)<6 { action += 1 }
            if abs(r-reference.0)<6 && abs(g-reference.1)<6 && abs(b-reference.2)<6 { detail += 1 }
        }
        return (room, action, detail)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        guard !started, let host = window?.rootViewController else { return }
        started = true
        Task { @MainActor in
            let empty = #"{"floorVersion":1,"state":"Idle","battery":87,"walls":[],"rooms":[]}"#
            let populated = """
            {"floorVersion":1,"state":"Idle","statusAgeMs":300,"battery":87,"walls":[[[0,2000],[2000,2000]]],
             "location":{"x":200,"y":250,"age":400},"rooms":[
             {"name":"Reading room","area":4,"anchor":{"x":1000,"y":1000,"width":2000},
              "points":[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]}]}
            """
            let recording = """
            {"run":10000,"at":9000,"points":[0,1000,1000,3000,1200,1200,42000,1700,300],"gaps":[2]}
            """
            let replay = try! JSONDecoder().decode(RunReplay.self, from: Data(recording.utf8))
            let sizes = [(320,568),(390,844),(844,390),(820,1180)]
            var results = ""
            let cases = sizes.map { ($0.0, $0.1, SweepLanguage.en) } +
                SweepLanguage.allCases.dropFirst().map { (320, 568, $0) }
            for (w,h,language) in cases {
                precondition(language == .en || language("Open controls") != "Open controls")
                let textSizes: [DynamicTypeSize] = (w == 320 || w == 844) ? [.large, .accessibility1] : [.large]
                for size in textSizes {
                    for dark in [false, true] {
                      for kind in Screen.allCases {
                        if (w != 320 || language != .en) && [.welcome, .empty, .disconnected].contains(kind) { continue }
                        let json = kind == .empty ? empty : populated
                        // Start a fresh clock per case so the synthetic fix never ages out.
                        let frame = try! JSONDecoder().decode(FloorFrame.self, from: Data(json.utf8))
                        // A UIKit child hosting controller is not a SwiftUI WindowGroup.
                        // Use the actual host scene for the same phase input as History.
                        let phase: ScenePhase = scene.activationState == .foregroundActive ? .active : .inactive
                        let view = fixture(kind, frame: frame, replay: replay, phase: phase, language: language)
                            .environment(\.sweepLanguage, language)
                            .environment(\.locale, language.locale)
                            .environment(\.colorScheme, dark ? .dark : .light)
                            .environment(\.dynamicTypeSize, size)
                        let screen = UIHostingController(rootView: view)
                        screen.overrideUserInterfaceStyle = dark ? .dark : .light
                        screen.view.backgroundColor = .systemBackground
                        host.addChild(screen)
                        host.view.addSubview(screen.view)
                        screen.view.frame = CGRect(x: 0, y: 0, width: w, height: h)
                        screen.didMove(toParent: host)
                        screen.view.layoutIfNeeded()
                        try? await Task.sleep(nanoseconds: 600_000_000)
                        let top = paint(in: screen.view, dark: dark, kind: kind)
                        var action = top.action
                        if ([.map, .empty, .disconnected].contains(kind) && size.isAccessibilitySize && action < 1800) ||
                            (kind == .replay && action < 1200) {
                            revealControls(in: screen.view, replay: kind == .replay)
                            try? await Task.sleep(nanoseconds: 250_000_000)
                            action = paint(in: screen.view, dark: dark, kind: kind).action
                        }
                        let style = dark ? "dark" : "light"
                        let text = size.isAccessibilitySize ? "accessibility1" : "large"
                        let detail = kind == .home3D ? "wall" : kind == .replay ? "marker" : "canvas"
                        results += "\(w)x\(h) room pixels \(top.room) action pixels \(action) \(detail) pixels \(top.detail) \(style) \(text) \(kind.rawValue) \(language.rawValue)\n"
                        if kind == .replay && w == 390 {
                            screen.rootView = fixture(kind, frame: frame, replay: replay, phase: .inactive, language: language)
                                .environment(\.sweepLanguage, language)
                                .environment(\.locale, language.locale)
                                .environment(\.colorScheme, dark ? .dark : .light)
                                .environment(\.dynamicTypeSize, size)
                            try? await Task.sleep(nanoseconds: 300_000_000)
                            let hidden = paint(in: screen.view, dark: dark, kind: kind)
                            if hidden.room != 0 || hidden.action != 0 || hidden.detail != 0 {
                                results += "Inactive replay leaked content\n"
                            }
                        }
                        screen.willMove(toParent: nil)
                        screen.view.removeFromSuperview()
                        screen.removeFromParent()
                      }
                    }
                }
            }
            try! results.write(toFile: NSHomeDirectory()+"/Documents/layout.txt", atomically: true, encoding: .utf8)
        }
    }
}
