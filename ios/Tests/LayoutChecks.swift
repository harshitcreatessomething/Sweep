import SwiftUI
import UIKit

// This target has no sign-in, WebKit view, credentials or command transport.
@main
final class LayoutChecks: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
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
            let frame = try! JSONDecoder().decode(FloorFrame.self, from: Data(json.utf8))
            let sizes = [(320,568),(390,844),(844,390),(820,1180)]
            for (w,h) in sizes {
                let screen = UIHostingController(rootView: Dashboard(frame:frame, showing:.constant(false)))
                host.addChild(screen)
                host.view.addSubview(screen.view)
                screen.view.frame = CGRect(x:0,y:0,width:w,height:h)
                screen.didMove(toParent:host)
                screen.view.layoutIfNeeded()
                try? await Task.sleep(nanoseconds: 600_000_000)
                let format = UIGraphicsImageRendererFormat()
                format.scale = 1
                format.opaque = true
                let image = UIGraphicsImageRenderer(size:screen.view.bounds.size,format:format).image { _ in
                    screen.view.drawHierarchy(in:screen.view.bounds,afterScreenUpdates:true)
                }
                var bytes = [UInt8](repeating:0,count:w*h*4)
                bytes.withUnsafeMutableBytes { buffer in
                    let ctx = CGContext(data:buffer.baseAddress,width:w,height:h,bitsPerComponent:8,bytesPerRow:w*4,
                                        space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
                    ctx.draw(image.cgImage!,in: CGRect(x:0,y:0,width:w,height:h))
                }
                // Require visible room paint and action blue, allowing for colour rounding.
                var room = 0, action = 0
                for i in stride(from:0,to:bytes.count,by:4) {
                    let r = Int(bytes[i]), g = Int(bytes[i+1]), b = Int(bytes[i+2])
                    if (abs(r-165)<6 && abs(g-187)<6 && abs(b-248)<6) || abs(r-183)<6 && abs(g-210)<6 && abs(b-252)<6 { room += 1 }
                    if abs(r-36)<6 && abs(g-85)<6 && abs(b-219)<6 { action += 1 }
                }
                let result = "\(w)x\(h) room pixels \(room) action pixels \(action)\n"
                let path = NSHomeDirectory()+"/Documents/\(w).txt"
                try! result.write(toFile:path,atomically:true,encoding:.utf8)
                screen.willMove(toParent:nil)
                screen.view.removeFromSuperview()
                screen.removeFromParent()
            }
        }
        return true
    }
}
