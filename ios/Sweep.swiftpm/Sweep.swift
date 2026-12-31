import SwiftUI
import WebKit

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
                  next.isValid else { return }
            if owner.frame == nil && next.mapState != "editing" { owner.showing = false }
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

private extension Color {
    init(rgb: Int) {
        self.init(.sRGB, red: Double(rgb >> 16 & 255) / 255,
                  green: Double(rgb >> 8 & 255) / 255, blue: Double(rgb & 255) / 255)
    }
}

enum Finish: String, CaseIterable {
    case cloud = "Cloud blue"
    case clay = "Warm clay"
    var ink: Color { Color(rgb: self == .cloud ? 0x141F36 : 0x28221F) }
    var muted: Color { Color(rgb: self == .cloud ? 0x52627A : 0x706159) }
    var canvas: Color { Color(rgb: self == .cloud ? 0xF0F4FB : 0xF7F3ED) }
    var accent: Color { Color(rgb: self == .cloud ? 0x2455DB : 0xB5421E) }
    var action: Color { self == .cloud ? accent : ink }
    var rooms: [Color] {
        let values = self == .cloud
            ? [0xB7D2FC,0xD5E7FF,0xBEE6F3,0xCDD6FB,0xA5CDF4,0xD7EFF8]
            : [0xF4CEAF,0xDDD9BF,0xF4DEB0,0xE8C6BC,0xD9D1E4,0xC5DADC]
        return values.map { Color(rgb: $0) }
    }
}

struct Plan: View {
    let frame: FloorFrame
    let date: Date
    let showTrail: Bool
    private var age: Int { frame.age(date) }
    @State private var inspected: FloorFrame.Room?
    @State private var following = false
    @State private var focus: CGPoint?
    private var target: CGPoint? {
        guard age < 15, let fix = frame.location else { return nil }
        return CGPoint(x: fix.x, y: fix.y)
    }
    private var roomSummary: String {
        frame.rooms.map { room in
            guard let area = room.area, area > 0 else { return room.name }
            return room.name + ", " + area.formatted(.number.precision(.fractionLength(1))) + " square metres"
        }.joined(separator: ", ")
    }
    private func fit() {
        inspected = nil
        following = false
        scale = 1
        offset = .zero
        focus = nil
    }
    @Binding var rooms: Bool
    @State private var browsing = false
    @State private var recentOnly = false
    let finish: Finish
    @State private var scale: CGFloat = 1
    @GestureState private var pinch: CGFloat = 1
    @State private var offset: CGSize = .zero
    @GestureState private var drag: CGSize = .zero
    private func projection(_ size: CGSize) -> FloorProjection? {
        FloorProjection(frame: frame, size: size, zoom: scale * pinch,
                        focus: focus, offset: offset, drag: drag)
    }

    private func map(size viewport: CGSize) -> some View {
        Canvas { context, size in
            guard let layout = projection(size) else { return }
            let project = layout.project
            let unit = layout.unit
            func line(_ points: [[Double]]) -> Path {
                var path = Path()
                path.addLines(points.map { project($0[0], $0[1]) })
                return path
            }
            if rooms {
                let palette = finish.rooms
                let current = frame.room(at: date)
                for (index, room) in frame.rooms.enumerated() {
                    let here = current == room
                    let liveFill = Color(rgb: finish == .cloud ? 0x97BFFF : 0xF5BD9A)
                    let base = here ? liveFill : palette[index % palette.count]
                    let colour = inspected == room ? finish.accent.opacity(0.46) : base
                    context.fill(line(room.points), with: .color(colour))
                }
            }
            if showTrail {
                for sample in frame.recent(at: date) {
                    let p = project(sample.x, sample.y)
                    let dot = Path(ellipseIn: CGRect(x: p.x-3, y: p.y-3, width: 6, height: 6))
                    let elapsed = max(0, date.timeIntervalSince(frame.received))
                    let opacity = 1 - 0.72 * (sample.age / 1000 + elapsed) / 300
                    context.fill(dot, with: .color(finish.accent.opacity(opacity)))
                    context.stroke(dot, with: .color(.white.opacity(opacity)), lineWidth: 1)
                }
            }
            // Each reported wall is an open path. No closing strokes across doors.
            for wall in frame.walls {
                context.stroke(line(wall), with: .color(finish.ink),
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
                    let label = context.resolve(Text(room.name).font(.caption.weight(.semibold)).foregroundColor(finish.ink))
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
                let shade = age < 15 ? finish.accent : finish.muted
                func disk(_ r: CGFloat) -> Path {
                    Path(ellipseIn: CGRect(x:p.x-r,y:p.y-r,width:r*2,height:r*2))
                }
                context.fill(disk(21), with:.color(shade.opacity(0.18)))
                context.fill(disk(12), with:.color(.white))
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
            following = false
            offset.width += $0.translation.width
            offset.height += $0.translation.height
        })
        .simultaneousGesture(SpatialTapGesture().onEnded { tap in
            guard rooms, let layout = projection(viewport) else { return }
            let hit = frame.room(containing: layout.floorPoint(tap.location))
            inspected = hit == inspected ? nil : hit
        })
        .clipped()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(rooms ? "Floor plan, " + roomSummary : "Reported walls")
        .accessibilityValue("Zoom \(Int(scale * 100)) percent")
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: scale = min(5, scale + 0.5)
            case .decrement: scale = max(1, scale - 0.5)
            @unknown default: break
            }
        }
    }

    private func detail(_ room: FloorFrame.Room) -> some View {
        HStack(spacing: 6) {
            VStack(alignment: .leading, spacing: 2) {
                Text(room.name).font(.subheadline.bold()).lineLimit(2)
                if let area = room.area, area > 0 {
                    Text("≈ \(area, format: .number.precision(.fractionLength(1))) m²")
                        .font(.caption).foregroundStyle(finish.muted)
                }
            }.accessibilityElement(children: .combine)
            Button { inspected = nil } label: {
                Image(systemName: "xmark.circle.fill").frame(width: 44, height: 44)
            }.accessibilityLabel("Close room details")
        }
        .padding(.leading, 14).padding(.vertical, 4)
        .background(.white, in: RoundedRectangle(cornerRadius: 18))
    }

    var body: some View {
        ZStack {
            GeometryReader { proxy in
                map(size: proxy.size)
                    .sheet(isPresented: $browsing) {
                        RoomDirectory(frame: frame, finish: finish, selected: inspected,
                                      date: date, recentOnly: recentOnly) { room in
                            guard let camera = frame.camera(for: room, size: proxy.size) else { return }
                            following = false
                            rooms = true
                            inspected = room
                            offset = .zero
                            focus = camera.centre
                            scale = camera.zoom
                        }
                    }
            }
            if frame.walls.isEmpty && (!rooms || frame.rooms.isEmpty) {
                VStack(spacing:12) {
                    Image(systemName:"square.dashed").font(.system(size:36, weight:.medium))
                        .foregroundStyle(finish.accent).frame(width:80,height:80)
                        .background(finish.accent.opacity(0.09),in:Circle())
                    Text("Waiting for walls").font(.title2.bold())
                    Text("Sweep draws only wall segments sent by your Cube.")
                        .multilineTextAlignment(.center).foregroundStyle(finish.muted)
                        .frame(maxWidth:280)
                }.allowsHitTesting(false)
            }
        }
        .onChange(of: rooms) { _, visible in
            if !visible { inspected = nil }
        }
        .onChange(of: frame.rooms) { _, updated in
            if let inspected, !updated.contains(inspected) { self.inspected = nil }
            if updated.isEmpty { browsing = false }
        }
        .onChange(of: target) { _, next in
            guard following else { return }
            if let next { focus = next } else { following = false }
        }
        .overlay(alignment: .topLeading) {
            if !frame.directory("").isEmpty {
                HStack(spacing: 8) {
                    Button {
                        recentOnly = false
                        browsing = true
                    } label: {
                        Label("Rooms", systemImage: "list.bullet")
                            .padding(.horizontal, 16).frame(minHeight: 44)
                            .background(.white, in: Capsule())
                    }
                    .accessibilityHint("Search for a room and locate it on the floor plan.")
                    if showTrail && !frame.recent(at: date).isEmpty {
                        Button {
                            recentOnly = true
                            browsing = true
                        } label: {
                            Image(systemName: "clock.arrow.circlepath")
                                .frame(width: 44, height: 44)
                                .foregroundStyle(.white)
                                .background(finish.accent, in: Circle())
                        }
                        .accessibilityLabel("Recent rooms")
                        .accessibilityHint("Find the last reported positions from the past five minutes.")
                    }
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(finish.accent)
                .shadow(color: finish.ink.opacity(0.10), radius: 7, y: 3)
                .padding(16)
            }
        }
        .overlay(alignment: .bottomTrailing) {
            HStack(spacing: 8) {
                if rooms, let inspected, frame.rooms.contains(inspected) {
                    detail(inspected)
                    Spacer(minLength: 0)
                }
                Button(action: fit) {
                    Image(systemName: "arrow.up.left.and.arrow.down.right")
                        .frame(width: 46, height: 46).background(.white, in: Circle())
                }.accessibilityLabel("Fit floor")
                Button {
                    guard let target else { return }
                    following.toggle()
                    if following {
                        inspected = nil
                        focus = target
                        scale = max(2, scale)
                        offset = .zero
                    }
                } label: {
                    Image(systemName: following ? "location.fill" : "location")
                        .frame(width: 46, height: 46)
                        .foregroundStyle(following ? Color.white : finish.accent)
                        .background(following ? finish.accent : Color.white, in: Circle())
                }
                .disabled(target == nil)
                .opacity(target == nil ? 0.42 : 1)
                .accessibilityLabel(following ? "Stop following robot" : "Follow robot")
                .accessibilityHint("Centres the map on fresh positions. Drag to stop following.")
            }
            .foregroundStyle(finish.accent)
            .shadow(color: finish.ink.opacity(0.10), radius: 7, y: 3).padding(16)
        }
    }
}

struct Dashboard: View {
    let frame: FloorFrame
    @Binding var showing: Bool
    @AppStorage("sweep.showTrail") private var showTrail = true
    @State private var showRooms = true
    @State private var showingHistory = false
    @AppStorage("sweep.finish") private var finish: Finish = .cloud
    private func noticeView(_ notice: FloorFrame.MapNotice) -> some View {
        let message = VStack(spacing: 10) {
            Image(systemName: notice.symbol).font(.title)
                .foregroundStyle(finish.accent).frame(width: 58, height: 58)
                .background(finish.accent.opacity(0.09), in: Circle())
                .accessibilityHidden(true)
            Text(notice.title).font(.title3.bold())
            Text(notice.detail).foregroundStyle(finish.muted)
        }
        .accessibilityElement(children: .combine)
        .multilineTextAlignment(.center).frame(maxWidth: 320).padding(.horizontal, 18)
        .fixedSize(horizontal: false, vertical: true)
        return ViewThatFits(in: .vertical) {
            message
            ScrollView { message }
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    var body: some View {
        TimelineView(.periodic(from:.now,by:1)) { tick in
            let age = frame.age(tick.date)
            let place = frame.room(at: tick.date)?.name ?? "Position received"
            let stale = tick.date.timeIntervalSince(frame.received) >= 15
            GeometryReader { viewport in
                let wide = viewport.size.width > viewport.size.height && viewport.size.width >= 550
                let layout = wide ? AnyLayout(HStackLayout(spacing: 0)) : AnyLayout(VStackLayout(spacing: 0))
                layout {
                    VStack(spacing: 0) {
                        HStack {
                            VStack(alignment:.leading,spacing:4) {
                                Text("My home").font(.largeTitle.bold()).tracking(-1)
                                if frame.mapNotice == nil {
                                    Text(frame.mapSummary).font(.subheadline).monospacedDigit()
                                        .foregroundStyle(finish.muted)
                                }
                            }
                            Spacer()
                            Menu {
                                Button("Cleaning history", systemImage: "calendar") { showingHistory = true }
                                Toggle("Room colours",isOn:$showRooms)
                                Toggle("Recent positions · 5 min", isOn: $showTrail)
                                Picker("Appearance",selection:$finish) {
                                    ForEach(Finish.allCases,id: \.self) { style in
                                        Text(style.rawValue).tag(style)
                                    }
                                }
                            } label: {
                                Image(systemName:"square.3.layers.3d").frame(width:46,height:46)
                                    .foregroundStyle(finish.accent).background(.white,in:Circle()).shadow(color:finish.ink.opacity(0.07),radius:7,y:3)
                            }.accessibilityLabel("Cleaning history, map layers and appearance")
                        }.padding(.horizontal,22)
                        if let notice = frame.mapNotice {
                            noticeView(notice)
                        } else {
                            Plan(frame:frame,date:tick.date,showTrail:showTrail,rooms:$showRooms,finish:finish)
                                .id(frame.floorVersion)
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .frame(minHeight: wide ? 0 : min(240, viewport.size.height * 0.48))
                    ViewThatFits(in: .vertical) {
                        statusPanel(age: age, place: place, stale: stale).fixedSize(horizontal: false, vertical: true)
                        ScrollView { statusPanel(age: age, place: place, stale: stale) }
                    }
                    .frame(width: wide ? min(340, viewport.size.width * 0.45) : nil)
                    .frame(maxHeight: wide ? nil : viewport.size.height * 0.52)
                }
            }
        }.background(finish.canvas.ignoresSafeArea()).foregroundStyle(finish.ink).tint(finish.accent).preferredColorScheme(.light)
        .sheet(isPresented: $showingHistory) { CleaningHistoryView(runs: frame.history?.runs) }
    }

    private func statusPanel(age: Int, place: String, stale: Bool) -> some View {
        VStack(alignment:.leading,spacing:16) {
            HStack {
                VStack(alignment:.leading,spacing:4) {
                    Text("Yeedi Cube").font(.title2.bold())
                    Text(stale ? "Waiting for status" : frame.state).foregroundStyle(finish.muted)
                }
                Spacer()
                if !stale, let level = frame.battery {
                    Label("\(level)%",systemImage:"battery.\(min(100,max(0,level/25*25)))percent")
                        .foregroundStyle(finish.accent).monospacedDigit()
                }
            }
            HStack(spacing: 12) {
                let fresh = age < 15 && !stale
                Image(systemName: fresh ? "location.fill" : "clock")
                    .frame(width: 38, height: 38)
                    .foregroundStyle(fresh ? finish.accent : finish.muted)
                    .background(finish.canvas, in: Circle())
                VStack(alignment: .leading, spacing: 3) {
                    Text(fresh ? place : (age >= 120 ? "Position unavailable" : "Last known position"))
                        .font(.headline)
                    Text(age >= 120 ? "Waiting for the next reading" :
                        (age == 0 ? "Updated just now" : "Updated \(age)s ago"))
                        .font(.caption).foregroundStyle(finish.muted).monospacedDigit()
                }
            }.accessibilityElement(children: .combine)
            Button { showing = true } label: {
                Label(frame.mapNotice?.action ?? "Open controls",
                      systemImage: frame.mapNotice == nil ? "slider.horizontal.3" : "arrow.right")
                    .font(.headline).frame(maxWidth:.infinity,minHeight:54)
                    .foregroundStyle(.white).background(finish.action,in:Capsule())
            }
        }.padding(24).background(.white,in:RoundedRectangle(cornerRadius:32)).shadow(color:finish.ink.opacity(0.08),radius:15,y:6).padding(12)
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
