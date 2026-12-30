import SwiftUI
import WebKit

struct FloorFrame: Decodable {
    struct Fix: Decodable {
        let x, y, age: Double
    }
    struct Anchor: Decodable { let x, y, width: Double }
    struct Room: Decodable {
        let anchor: Anchor
        let name: String
        let points: [[Double]]
    }
    let state: String
    let battery: Int?
    let location: Fix?
    let walls: [[[Double]]]
    let rooms: [Room]
    var received = Date()
    enum CodingKeys: String, CodingKey { case state, battery, location, walls, rooms }
    func age(_ now: Date) -> Int {
        guard let location else { return 120 }
        return Int(min(120, max(0, now.timeIntervalSince(received) + location.age / 1000)))
    }
}

// The existing sign-in and controls stay inside their original HTTPS origin.
// The native view receives a display frame, never a credential or control ticket.
struct Portal: UIViewRepresentable {
    @Binding var frame: FloorFrame?
    @Binding var showing: Bool
    @Binding var failure: Bool
    static let host = "sweep.harshitpatel.me"

    class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        let owner: Portal
        init(_ owner: Portal) { self.owner = owner }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            let url = action.request.url
            let permitted = url?.scheme == "https" && url?.host == Portal.host
                && (url?.port ?? 443) == 443 && action.targetFrame?.isMainFrame == true
            decisionHandler(permitted ? .allow : .cancel)
        }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            owner.failure = true
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            owner.frame = nil
            owner.failure = true
        }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            let origin = message.frameInfo.securityOrigin
            guard message.frameInfo.isMainFrame, origin.protocol == "https",
                  origin.host == Portal.host, [0,443].contains(origin.port) else { return }
            if message.body is NSNull {
                owner.frame = nil
                owner.showing = true
                return
            }
            guard JSONSerialization.isValidJSONObject(message.body),
                  let bytes = try? JSONSerialization.data(withJSONObject: message.body),
                  bytes.count < 3_000_000,
                  let next = try? JSONDecoder().decode(FloorFrame.self, from: bytes),
                  (next.walls + next.rooms.map(\.points)).allSatisfy({ line in
                      line.allSatisfy { $0.count == 2 && $0.allSatisfy { abs($0) < 1_000_000 } }
                  }) else { return }
            if owner.frame == nil { owner.showing = false }
            owner.frame = next
        }
    }
    func makeCoordinator() -> Bridge { Bridge(self) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "sweepFrame")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.load(URLRequest(url: URL(string: "https://" + Self.host + "/")!))
        return web
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
    static func dismantleUIView(_ web: WKWebView, coordinator: Bridge) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "sweepFrame")
        web.stopLoading()
    }
}

private let jade = Color(red: 0.48, green: 0.95, blue: 0.77)
private let ink = Color(red: 0.055, green: 0.085, blue: 0.098)

struct Plan: View {
    let frame: FloorFrame
    let age: Int
    let rooms: Bool
    @State private var scale: CGFloat = 1
    @GestureState private var pinch: CGFloat = 1
    @State private var offset: CGSize = .zero
    @GestureState private var drag: CGSize = .zero
    var body: some View {
        ZStack {
            Canvas { context, size in
                let points = (frame.walls + frame.rooms.map(\.points)).flatMap { $0 }
                let xs = points.map { $0[0] }, ys = points.map { $0[1] }
                guard let left = xs.min(), let right = xs.max(),
                      let top = ys.max(), let bottom = ys.min() else { return }
                let unit = max(0.01, min((size.width - 56) / max(1, right-left),
                                         (size.height - 56) / max(1, top-bottom))) * min(5, max(1, scale * pinch))
                func project(_ x: Double, _ y: Double) -> CGPoint {
                    CGPoint(x: size.width/2 + offset.width + drag.width + (x-(left+right)/2)*unit,
                            y: size.height/2 + offset.height + drag.height - (y-(top+bottom)/2)*unit)
                }
                func line(_ points: [[Double]]) -> Path {
                    var path = Path()
                    path.addLines(points.map { project($0[0], $0[1]) })
                    return path
                }
                if rooms {
                    let palette: [Color] = [jade, .cyan, .indigo, .orange, .purple, .blue]
                    for (index, room) in frame.rooms.enumerated() {
                        context.fill(line(room.points), with: .color(palette[index % palette.count].opacity(0.23)))
                    }
                }
                // Each reported wall is an open path. No closing strokes across doors.
                for wall in frame.walls {
                    context.stroke(line(wall), with: .color(.white.opacity(0.9)),
                                   style: StrokeStyle(lineWidth: 2.6, lineCap: .butt, lineJoin: .round))
                }
                if rooms {
                    var occupied: [CGRect] = []
                    if let fix = frame.location, age < 120 {
                        let p = project(fix.x, fix.y)
                        occupied.append(CGRect(x:p.x-18,y:p.y-18,width:36,height:36))
                    }
                    for room in frame.rooms {
                        let center = project(room.anchor.x,room.anchor.y)
                        let label = context.resolve(Text(room.name).font(.caption.weight(.semibold)).foregroundColor(.white))
                        let box = label.measure(in: CGSize(width: 500, height: 100))
                        let rect = CGRect(x:center.x-box.width/2, y:center.y-box.height/2,
                                          width:box.width, height:box.height).insetBy(dx:-3,dy:-2)
                        if rect.width < room.anchor.width * unit && !occupied.contains(where:{ $0.intersects(rect) }) {
                            occupied.append(rect)
                            context.draw(label, at:center)
                        }
                    }
                }
                if let fix = frame.location, age < 120 {
                    let p = project(fix.x,fix.y)
                    let shade = age < 15 ? jade : Color.gray
                    func disk(_ r: CGFloat) -> Path {
                        Path(ellipseIn: CGRect(x:p.x-r,y:p.y-r,width:r*2,height:r*2))
                    }
                    context.fill(disk(21), with:.color(shade.opacity(0.18)))
                    context.fill(disk(12), with:.color(ink))
                    context.stroke(disk(12), with:.color(shade),lineWidth:2)
                    context.fill(disk(4), with:.color(shade))
                }
            }
            .contentShape(Rectangle())
            .gesture(MagnifyGesture().updating($pinch) { value, state, _ in
                state = value.magnification
            }.onEnded { scale = min(5,max(1,scale * $0.magnification)) })
            .simultaneousGesture(DragGesture().updating($drag) { value, state, _ in
                state = value.translation
            }.onEnded {
                offset.width += $0.translation.width
                offset.height += $0.translation.height
            })
            .clipped()
            .accessibilityLabel("Floor plan, "+frame.rooms.map(\.name).joined(separator: ", "))
            if frame.walls.isEmpty && (!rooms || frame.rooms.isEmpty) {
                ContentUnavailableView("Waiting for walls", systemImage:"square.dashed",
                    description:Text("Sweep draws only wall segments sent by your Cube."))
                    .allowsHitTesting(false)
            }
        }
        .overlay(alignment:.bottomTrailing) {
            Button { scale = 1; offset = .zero } label: {
                Image(systemName:"scope").frame(width:46,height:46)
            }.background(.thinMaterial,in:Circle()).accessibilityLabel("Fit floor").padding(16)
        }
    }
}

struct Dashboard: View {
    let frame: FloorFrame
    @Binding var showing: Bool
    @State private var showRooms = true
    var body: some View {
        TimelineView(.periodic(from:.now,by:1)) { tick in
            let age = frame.age(tick.date)
            let stale = tick.date.timeIntervalSince(frame.received) >= 15
            VStack(spacing:0) {
                HStack {
                    VStack(alignment:.leading,spacing:4) {
                        Text("My home").font(.largeTitle.bold()).tracking(-1)
                        Text(frame.walls.isEmpty ? "No wall data" : "Reported walls")
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    Menu {
                        Toggle("Room colours",isOn:$showRooms)
                    } label: {
                        Image(systemName:"square.3.layers.3d").frame(width:46,height:46)
                            .background(.thinMaterial,in:Circle())
                    }.accessibilityLabel("Map layers")
                }.padding(.horizontal,22)
                Plan(frame:frame,age:age,rooms:showRooms)
                VStack(alignment:.leading,spacing:16) {
                    HStack {
                        VStack(alignment:.leading,spacing:4) {
                            Text("Yeedi Cube").font(.title2.bold())
                            Text(stale ? "Waiting for status" : frame.state).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if !stale, let level = frame.battery {
                            Label("\(level)%",systemImage:"battery.\(min(100,max(0,level/25*25)))percent")
                                .foregroundStyle(jade).monospacedDigit()
                        }
                    }
                    Label(age >= 120 ? "Position unavailable" :
                            (age >= 15 || stale ? "Last seen \(age)s ago" : "Position received \(age)s ago"),
                          systemImage:"location.fill").font(.subheadline).monospacedDigit()
                        .foregroundStyle(age < 15 && !stale ? jade : Color.secondary)
                    Button { showing = true } label: {
                        Label("Open controls",systemImage:"slider.horizontal.3")
                            .font(.headline).frame(maxWidth:.infinity,minHeight:54)
                            .foregroundStyle(ink).background(jade,in:Capsule())
                    }
                }.padding(24).background(.thinMaterial,in:RoundedRectangle(cornerRadius:32)).padding(12)
            }
        }.background(ink).foregroundStyle(.white).preferredColorScheme(.dark)
    }
}

struct Home: View {
    @State private var frame: FloorFrame?
    @State private var showing = true
    @State private var failed = false
    @State private var retry = 0
    @Environment(\.scenePhase) var phase
    var body: some View {
        ZStack {
            VStack(spacing:0) {
                if showing && frame != nil {
                    Button("Back to live map",systemImage:"chevron.left") { showing = false }
                        .frame(maxWidth:.infinity,alignment:.leading).padding()
                }
                Portal(frame:$frame,showing:$showing,failure:$failed).id(retry)
            }.allowsHitTesting(showing).accessibilityHidden(!showing)
            if let frame, !showing { Dashboard(frame:frame,showing:$showing) }
            if failed {
                VStack {
                    Text("Sweep couldn’t connect").font(.headline)
                    Button("Try again") { frame = nil; showing = true; failed = false; retry += 1 }
                }.frame(maxWidth:.infinity,maxHeight:.infinity).background(.background)
            }
            if phase != .active { Color.black.ignoresSafeArea() }
        }
    }
}

@main struct SweepApp: App {
    var body: some Scene { WindowGroup { Home() } }
}
