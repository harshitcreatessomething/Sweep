import SwiftUI
import UIKit

// This target has no sign-in, WebKit view, credentials or command transport.
@main
final class LayoutChecks: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    // The large-text layout may put the controls below the fold. Exercise the
    // scrollable content rather than reducing the button's visibility threshold.
    private func revealControls(in view: UIView) {
        if let scroll = view as? UIScrollView {
            let end = scroll.contentSize.height - scroll.bounds.height + scroll.adjustedContentInset.bottom
            if end > scroll.contentOffset.y {
                scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: end), animated: false)
                scroll.layoutIfNeeded()
            }
        }
        for child in view.subviews { revealControls(in: child) }
    }

    private func paint(in view: UIView, scene: String, dark: Bool, preview: Bool = false) -> (room: Int, action: Int, canvas: Int) {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let image = UIGraphicsImageRenderer(size: view.bounds.size, format: format).image { _ in
            view.drawHierarchy(in: view.bounds, afterScreenUpdates: true)
        }
        if preview {
            let url = URL.documentsDirectory.appending(path: scene + ".jpg")
            try! image.jpegData(compressionQuality: 0.55)!.write(to: url)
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
        // Disconnecting clears the current-room highlight but preserves the floor.
        let fill = scene == "disconnected" ? (dark ? (36,60,97) : (183,210,252)) :
                                            (dark ? (36,87,149) : (151,191,255))
        let button = dark ? (156,189,255) : (36,85,219)
        let background = dark ? (16,25,41) : (240,244,251)
        var room = 0, action = 0, canvas = 0, span = 0
        for i in stride(from: 0, to: bytes.count, by: 4) {
            let r = Int(bytes[i]), g = Int(bytes[i+1]), b = Int(bytes[i+2])
            if scene == "welcome" {
                // A prominent system button spans the phone. Do not count blue
                // glyphs or links as evidence that Continue is on screen.
                if i % (4*w) == 0 { span = 0 }
                span = b > r + 80 && b > g + 40 ? span + 1 : 0
                if span > 60 { action += 1 }
                if dark ? max(r,g,b) < 48 : min(r,g,b) > 230 { canvas += 1 }
                continue
            }
            if abs(r-fill.0)<6 && abs(g-fill.1)<6 && abs(b-fill.2)<6 { room += 1 }
            if abs(r-button.0)<6 && abs(g-button.1)<6 && abs(b-button.2)<6 { action += 1 }
            if abs(r-background.0)<6 && abs(g-background.1)<6 && abs(b-background.2)<6 { canvas += 1 }
        }
        return (room, action, canvas)
    }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let host = UIViewController()
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = host
        self.window = window
        window.makeKeyAndVisible()
        Task { @MainActor in
            let json = """
            {"floorVersion":1,"state":"Idle","battery":87,"walls":[[[0,0],[2000,0]]],
             "location":{"x":200,"y":250,"age":400},"rooms":[
             {"name":"Reading room","area":4,"anchor":{"x":1000,"y":1000,"width":2000},
              "points":[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]}]}
            """
            let empty = #"{"floorVersion":1,"state":"Idle","battery":87,"walls":[],"rooms":[]}"#
            let cases = [("map",320,568), ("map",390,844), ("map",844,390), ("map",820,1180),
                         ("welcome",320,568), ("empty",320,568), ("disconnected",320,568)]
            var results = ""
            for (scene,w,h) in cases {
                let textSizes: [DynamicTypeSize] = (w == 320 || w == 844) ? [.large, .accessibility1] : [.large]
                for size in textSizes {
                    for dark in [false, true] {
                        // Start a fresh clock per case so the synthetic fix never ages out.
                        let body = scene == "empty" ? empty : json
                        let frame = try! JSONDecoder().decode(FloorFrame.self, from: Data(body.utf8))
                        let root = Home(sample: scene == "welcome" ? nil : frame, disconnected: scene == "disconnected")
                            .environment(\.colorScheme, dark ? .dark : .light)
                            .environment(\.dynamicTypeSize, size)
                        let screen = UIHostingController(rootView: root)
                        screen.overrideUserInterfaceStyle = dark ? .dark : .light
                        screen.view.backgroundColor = .systemBackground
                        host.addChild(screen)
                        host.view.addSubview(screen.view)
                        screen.view.frame = CGRect(x: 0, y: 0, width: w, height: h)
                        screen.didMove(toParent: host)
                        screen.view.layoutIfNeeded()
                        try? await Task.sleep(nanoseconds: 600_000_000)
                        let top = paint(in: screen.view, scene: scene, dark: dark,
                                        preview: w == 320 && !dark && size == .large)
                        var action = top.action
                        if scene != "welcome" && size.isAccessibilitySize && action < 1800 {
                            revealControls(in: screen.view)
                            try? await Task.sleep(nanoseconds: 250_000_000)
                            action = paint(in: screen.view, scene: scene, dark: dark).action
                        }
                        let style = dark ? "dark" : "light"
                        let text = size.isAccessibilitySize ? "accessibility1" : "large"
                        results += "\(w)x\(h) room pixels \(top.room) action pixels \(action) canvas pixels \(top.canvas) \(style) \(text) \(scene)\n"
                        screen.willMove(toParent: nil)
                        screen.view.removeFromSuperview()
                        screen.removeFromParent()
                    }
                }
            }
            try! results.write(toFile: NSHomeDirectory()+"/Documents/layout.txt", atomically: true, encoding: .utf8)
        }
        return true
    }
}
