import SwiftUI
import WebKit
import Network

// The view holds no cookie, transport or path cache. Keep exactly one weak
// reference to the current page and invalidate pending reads on interruptions.
@MainActor
final class ReplaySource {
    weak var web: WKWebView?
    private(set) var epoch = UUID()
    private var version: Int?
    private var received: Date?
    private var available: [Int64] = []

    func update(_ frame: FloorFrame?) {
        if frame == nil || version != frame?.floorVersion { epoch = UUID() }
        version = frame?.floorVersion
        received = frame?.received
        available = frame?.replayIDs ?? []
    }

    func read(_ run: Int64, version: Int, session: UUID) async -> RunReplay? {
        guard let page = web else { return nil }
        func current() -> Bool {
            guard session == epoch, web === page, !page.isLoading, let url = page.url,
                  url.scheme == "https", url.host == SweepLinks.host, (url.port ?? 443) == 443,
                  let received, self.version == version, available.contains(run),
                  page.window?.windowScene?.activationState == .foregroundActive, !Task.isCancelled else { return false }
            return (0..<15).contains(Date().timeIntervalSince(received))
        }
        guard current() else { return nil }
        // The overload with two "in" labels returns Void. Always provide
        // its callback and revalidate the page after receiving the answer.
        let replay = await RunReplay.request(run) { finish in
            page.callAsyncJavaScript(
                "return await window.sweepNativeReplay(run, version)",
                arguments: ["run": NSNumber(value: run), "version": version], in: nil, in: .page
            ) { response in
                switch response {
                case .success(let value): finish(value)
                case .failure: finish(nil)
                }
            }
        }
        return current() ? replay : nil
    }
}

// Credentials and control requests stay in the single, origin-restricted web view.
@MainActor
struct Portal: UIViewRepresentable {
    @Binding var frame: FloorFrame?
    @Binding var showing: Bool
    @Binding var connection: PortalState
    @Binding var offline: Bool
    let replays: ReplaySource
    @Binding var language: SweepLanguage
    static let host = SweepLinks.host
    static let home = URL(string: "https://" + host + "/")!

    @MainActor
    final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate, ShortcutPortal {
        var owner: Portal
        private var sentLanguage: SweepLanguage?
        let monitor = NWPathMonitor()
        var active = true
        weak var web: WKWebView?
        private var pageReady = false
        private var authenticated = false
        private var committed = false

        init(_ owner: Portal) { self.owner = owner }

        func invalidateShortcuts() {
            authenticated = false
            ShortcutRouter.shared.invalidate(self)
        }

        func respond(to request: CubeRequest) async throws -> String? {
            guard active, committed, pageReady, authenticated, !owner.offline, owner.connection == .ready,
                  let frame = owner.frame, (0..<15).contains(Date().timeIntervalSince(frame.received)),
                  let web, web.url == Portal.home, !web.isLoading,
                  let scene = web.window?.windowScene, scene.activationState != .background else { return nil }
            if request.showControls { owner.showing = true }
            return try await web.callAsyncJavaScript("return await window.sweepShortcut(action,room)",
                                                    arguments: request.arguments, in: nil, contentWorld: .page) as? String
        }

        func syncLanguage(_ web: WKWebView) {
            guard active, !web.isLoading, let url = web.url, url.scheme == "https",
                  url.host == Portal.host, (url.port ?? 443) == 443,
                  url.user == nil, url.password == nil, sentLanguage != owner.language else { return }
            sentLanguage = owner.language
            web.callAsyncJavaScript("window.sweepLanguage?.(code)",
                                    arguments: ["code": owner.language.rawValue],
                                    in: nil, in: .page) { _ in }
        }

        func observePath() {
            monitor.pathUpdateHandler = { [weak self] path in
                let lost = path.status != .satisfied
                DispatchQueue.main.async {
                    guard let self, self.active else { return }
                    if lost { self.invalidateShortcuts() }
                    if self.owner.offline && !lost && self.owner.frame != nil {
                        self.owner.connection = .interrupted
                    }
                    if lost { self.owner.replays.update(nil) }
                    self.owner.offline = lost
                    #if SWEEP_WIDGETS
                    if lost { LiveUpdates.shared.disconnected() }
                    #endif
                }
            }
            monitor.start(queue: DispatchQueue(label: "Sweep.Path"))
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            let url = action.request.url
            // Leave the sign-in form, edits and stop controls mounted when reading help.
            if active, action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
               action.targetFrame == nil, let page = SweepLinks.publicPage(url) {
                decisionHandler(.cancel)
                UIApplication.shared.open(page)
                return
            }
            // The signed-out demo is an inline, sandboxed child. It cannot
            // navigate the portal or use the main frame's message handlers.
            if active, committed, !authenticated, webView === web, webView.url == Portal.home,
               action.sourceFrame.isMainFrame, action.targetFrame?.isMainFrame == false,
               url?.absoluteString == "about:srcdoc" {
                decisionHandler(.allow)
                return
            }
            let permitted = url?.scheme == "https" && url?.host == Portal.host
                && (url?.port ?? 443) == 443 && action.targetFrame?.isMainFrame == true
            decisionHandler(active && permitted ? .allow : .cancel)
        }
        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            if active, committed, !authenticated, webView === web, webView.url == Portal.home,
               !response.isForMainFrame, response.response.url?.absoluteString == "about:srcdoc" {
                decisionHandler(.allow)
                return
            }
            guard active, let http = response.response as? HTTPURLResponse,
                  http.url?.scheme == "https", http.url?.host == Portal.host,
                  (http.url?.port ?? 443) == 443, (200..<300).contains(http.statusCode) else {
                if response.isForMainFrame { fail() }
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }
        private func fail(_ error: Error? = nil) {
            guard active else { return }
            invalidateShortcuts()
            pageReady = false
            if let error, (error as NSError).domain == NSURLErrorDomain, (error as NSError).code == NSURLErrorCancelled { return }
            owner.replays.update(nil)
            committed = false
            owner.connection = .failed
            #if SWEEP_WIDGETS
            LiveUpdates.shared.disconnected()
            #endif
        }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            fail(error)
        }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            fail(error)
        }
        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            guard active else { return }
            if pageReady || authenticated { invalidateShortcuts() }
            pageReady = false
            committed = false
            owner.replays.update(nil)
            owner.frame = nil
            owner.showing = true
        }
        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            guard active, webView === owner.replays.web else { return }
            if authenticated { invalidateShortcuts() }
            committed = true
        }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard active else { return }
            guard committed, webView === web else { return }
            pageReady = true
            sentLanguage = nil
            syncLanguage(webView)
            guard owner.connection != .interrupted else { return }
            owner.connection = .ready
            if authenticated { ShortcutRouter.shared.ready(self) }
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            guard active else { return }
            owner.frame = nil
            owner.showing = true
            fail()
        }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            let origin = message.frameInfo.securityOrigin
            guard active, committed, message.webView === web, message.webView === owner.replays.web, message.frameInfo.isMainFrame, origin.protocol == "https",
                  origin.host == Portal.host, [0,443].contains(origin.port) else { return }
            if message.name == "sweepLanguage" {
                guard let code = message.body as? String, let language = SweepLanguage(rawValue: code) else { return }
                sentLanguage = language
                owner.language = language
                return
            }
            guard message.name == "sweepFrame" else { return }
            if message.body is NSNull {
                invalidateShortcuts()
                #if SWEEP_WIDGETS
                LiveUpdates.shared.clear()
                #endif
                owner.replays.update(nil)
                owner.frame = nil
                owner.showing = true
                owner.connection = .ready
                return
            }
            // Follows the empty frame after an actual sign-out or deletion.
            if message.body as? String == "signedOut" {
                invalidateShortcuts()
                #if SWEEP_WIDGETS
                LiveUpdates.shared.signedOut()
                #endif
                return
            }
            if message.body as? String == "reconnecting" {
                invalidateShortcuts()
                #if SWEEP_WIDGETS
                LiveUpdates.shared.disconnected()
                #endif
                owner.replays.update(nil)
                owner.connection = .interrupted
                return
            }
            guard JSONSerialization.isValidJSONObject(message.body),
                  let bytes = try? JSONSerialization.data(withJSONObject: message.body),
                  bytes.count < 3_000_000,
                  var next = try? JSONDecoder().decode(FloorFrame.self, from: bytes),
                  next.isValid else { invalidateShortcuts(); owner.replays.update(nil); return }
            owner.connection = .ready
            if owner.frame == nil && next.mapState != "editing" { owner.showing = false }
            owner.replays.update(next)
            next.sessionEpoch = owner.replays.epoch
            owner.frame = next
            if !owner.offline && web?.url == Portal.home {
                authenticated = true
                if pageReady { ShortcutRouter.shared.ready(self) }
            }
            #if SWEEP_WIDGETS
            if !owner.offline { LiveUpdates.shared.receive(next) }
            #endif
        }
    }
    func makeCoordinator() -> Bridge { Bridge(self) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "sweepFrame")
        config.userContentController.add(context.coordinator, name: "sweepLanguage")
        let web = WKWebView(frame: .zero, configuration: config)
        replays.web = web
        web.navigationDelegate = context.coordinator
        context.coordinator.web = web
        ShortcutRouter.shared.attach(context.coordinator)
        context.coordinator.observePath()
        web.load(URLRequest(url: Self.home))
        return web
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {
        context.coordinator.owner = self
        context.coordinator.syncLanguage(uiView)
    }
    static func dismantleUIView(_ web: WKWebView, coordinator: Bridge) {
        coordinator.active = false
        coordinator.invalidateShortcuts()
        if coordinator.owner.replays.web === web {
            coordinator.owner.replays.update(nil)
            coordinator.owner.replays.web = nil
        }
        coordinator.monitor.cancel()
        web.navigationDelegate = nil
        web.configuration.userContentController.removeScriptMessageHandler(forName: "sweepFrame")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "sweepLanguage")
        web.stopLoading()
    }
}

private extension Color {
    init(rgb: Int) {
        self.init(.sRGB, red: Double(rgb >> 16 & 255) / 255,
                  green: Double(rgb >> 8 & 255) / 255, blue: Double(rgb & 255) / 255)
    }
}

private struct LanguageKey: EnvironmentKey {
    static let defaultValue = SweepLanguage.en
}

extension EnvironmentValues {
    var sweepLanguage: SweepLanguage {
        get { self[LanguageKey.self] }
        set { self[LanguageKey.self] = newValue }
    }
}

private struct LanguageMenu: View {
    @AppStorage("sweep.language") private var language = SweepLanguage.preferred()

    var body: some View {
        Menu {
            Picker(language("Language"), selection: $language) {
                ForEach(SweepLanguage.allCases, id: \.self) { option in
                    Text(option.name).tag(option)
                }
            }.pickerStyle(.inline)
        } label: {
            Label(language("Language") + " · " + language.name, systemImage: "globe")
                .fixedSize(horizontal: false, vertical: true)
                .frame(minHeight: 44)
        }
    }
}

enum Finish: String, CaseIterable {
    case cloud = "Cloud blue"
    case clay = "Warm clay"

    struct Palette {
        let ink, muted, canvas, surface, accent, action, onAction, currentRoom: Color
        let rooms: [Color]
    }

    func palette(_ scheme: ColorScheme) -> Palette {
        let dark = scheme == .dark
        func shade(_ cloud: Int, _ clay: Int) -> Color { Color(rgb: self == .cloud ? cloud : clay) }
        let ink = dark ? shade(0xEFF5FF, 0xFFF4ED) : shade(0x141F36, 0x28221F)
        let accent = dark ? shade(0x9CBDFF, 0xFFB48E) : shade(0x2455DB, 0xB5421E)
        let values: [Int]
        switch (self, dark) {
        case (.cloud, false): values = [0xB7D2FC,0xD5E7FF,0xBEE6F3,0xCDD6FB,0xA5CDF4,0xD7EFF8]
        case (.clay, false): values = [0xF4CEAF,0xDDD9BF,0xF4DEB0,0xE8C6BC,0xD9D1E4,0xC5DADC]
        case (.cloud, true): values = [0x243C61,0x29394D,0x204651,0x3A4166,0x184460,0x2F4758]
        case (.clay, true): values = [0x54382B,0x43412F,0x56412A,0x563339,0x41384D,0x314448]
        }
        return Palette(
            ink: ink,
            muted: dark ? shade(0xB4C3DA, 0xDBBFAE) : shade(0x52627A, 0x706159),
            canvas: dark ? shade(0x101929, 0x1C1716) : shade(0xF0F4FB, 0xF7F3ED),
            surface: dark ? shade(0x1B293E, 0x2E2522) : .white,
            accent: accent, action: dark || self == .cloud ? accent : ink,
            onAction: dark ? shade(0x0B1C38, 0x30170E) : .white,
            currentRoom: dark ? shade(0x245795, 0x824329) : shade(0x97BFFF, 0xF5BD9A),
            rooms: values.map { Color(rgb: $0) })
    }
}

struct Plan: View {
    @Environment(\.sweepLanguage) private var language
    let frame: FloorFrame
    let date: Date
    let showTrail: Bool
    private var age: Int { frame.age(date) }
    @State private var inspected: FloorFrame.Room?
    @State private var following = false
    @State private var focus: CGPoint?
    private var target: CGPoint? {
        guard let fix = frame.currentFix(at: date) else { return nil }
        return CGPoint(x: fix.x, y: fix.y)
    }
    private var mapValue: String {
        let zoom = Int(scale * 100).formatted(.number.locale(language.locale))
        var details = [language("Zoom {0} percent", zoom)]
        if rooms, let inspected { details.append(language("Selected room, {0}", inspected.name)) }
        if let current = frame.room(at: date) { details.append(language("Cube in {0}", current.name)) }
        if following { details.append(language("Following Cube")) }
        return details.joined(separator: ". ")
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
    let palette: Finish.Palette
    @Environment(\.dynamicTypeSize) private var typeSize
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
                let current = frame.room(at: date)
                for (index, room) in frame.rooms.enumerated() {
                    let here = current == room
                    let base = here ? palette.currentRoom : palette.rooms[index % palette.rooms.count]
                    let colour = inspected == room ? palette.accent.opacity(0.46) : base
                    context.fill(line(room.points), with: .color(colour))
                }
            }
            if showTrail {
                for sample in frame.recent(at: date) {
                    let p = project(sample.x, sample.y)
                    let dot = Path(ellipseIn: CGRect(x: p.x-3, y: p.y-3, width: 6, height: 6))
                    let elapsed = max(0, date.timeIntervalSince(frame.received))
                    let opacity = 1 - 0.72 * (sample.age / 1000 + elapsed) / 300
                    context.fill(dot, with: .color(palette.accent.opacity(opacity)))
                    context.stroke(dot, with: .color(palette.surface.opacity(opacity)), lineWidth: 1)
                }
            }
            // Each reported wall is an open path. No closing strokes across doors.
            for wall in frame.walls {
                context.stroke(line(wall), with: .color(palette.ink),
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
                    let label = context.resolve(Text(room.name).font(.caption.weight(.semibold)).foregroundColor(palette.ink))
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
                let shade = target == nil ? palette.muted : palette.accent
                func disk(_ r: CGFloat) -> Path {
                    Path(ellipseIn: CGRect(x:p.x-r,y:p.y-r,width:r*2,height:r*2))
                }
                context.fill(disk(21), with:.color(shade.opacity(0.18)))
                context.fill(disk(12), with:.color(palette.surface))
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
        .accessibilityLabel(rooms ? language("Floor plan, {0}", frame.mapSummary(in: language)) :
                            (frame.walls.isEmpty ? language("No reported walls") : language("Reported walls")))
        .accessibilityValue(mapValue)
        .accessibilityHint(frame.directory("").isEmpty ? language("Swipe up or down to zoom.") :
            language("Swipe up or down to zoom. Use Rooms to hear names and sizes."))
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: scale = min(5, scale + 0.5)
            case .decrement: scale = max(1, scale - 0.5)
            @unknown default: break
            }
        }
    }

    private func detail(_ room: FloorFrame.Room) -> some View {
        let description = VStack(alignment: .leading, spacing: 2) {
            Text(room.name).font(.subheadline.bold()).foregroundStyle(palette.ink)
            if let area = room.area, area > 0 {
                Text(language.area(area))
                    .font(.caption).foregroundStyle(palette.muted)
                    .accessibilityLabel(language.area(area, spoken: true))
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
        return HStack(spacing: 6) {
            ViewThatFits(in: .vertical) {
                description
                ScrollView { description }
            }.frame(maxHeight: 100)
            Button { inspected = nil } label: {
                Image(systemName: "xmark.circle.fill").frame(width: 44, height: 44)
            }.accessibilityLabel(language("Close room details"))
        }
        .padding(.leading, 14).padding(.vertical, 4)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 18))
    }

    var body: some View {
        ZStack {
            GeometryReader { proxy in
                map(size: proxy.size)
                    .sheet(isPresented: $browsing) {
                        RoomDirectory(frame: frame, palette: palette, selected: inspected,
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
                    Image(systemName:"square.dashed").font(.title)
                        .foregroundStyle(palette.accent)
                        .accessibilityHidden(true)
                    Text(language("Waiting for walls")).font(.title2.bold())
                    if !typeSize.isAccessibilitySize {
                        Text(language("Sweep draws only wall segments sent by your Cube."))
                            .foregroundStyle(palette.muted).frame(maxWidth:280)
                    }
                }.multilineTextAlignment(.center).allowsHitTesting(false)
                    .accessibilityElement(children: .combine)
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
                        ViewThatFits(in: .horizontal) {
                            Label(language("Rooms"), systemImage: "list.bullet").fixedSize()
                            Image(systemName: "list.bullet")
                        }
                        .padding(.horizontal, 16).frame(minHeight: 44)
                        .background(palette.surface, in: Capsule())
                    }
                    .accessibilityLabel(language("Rooms"))
                    .accessibilityHint(language("Search by name, hear room sizes and locate a room on the floor plan."))
                    if showTrail && !frame.recent(at: date).isEmpty {
                        Button {
                            recentOnly = true
                            browsing = true
                        } label: {
                            Image(systemName: "clock.arrow.circlepath")
                                .frame(width: 44, height: 44)
                                .foregroundStyle(palette.onAction)
                                .background(palette.accent, in: Circle())
                        }
                        .accessibilityLabel(language("Recent rooms"))
                        .accessibilityHint(language("Find the last reported positions from the past five minutes."))
                    }
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(palette.accent)
                .shadow(color: .black.opacity(0.10), radius: 7, y: 3)
                .padding(16)
            }
        }
        .overlay(alignment: .bottomTrailing) {
            let layout = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .trailing, spacing: 8))
                : AnyLayout(HStackLayout(spacing: 8))
            layout {
                if rooms, let inspected, frame.rooms.contains(inspected) {
                    detail(inspected)
                    if !typeSize.isAccessibilitySize { Spacer(minLength: 0) }
                }
                HStack(spacing: 8) {
                    Button(action: fit) {
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .frame(width: 46, height: 46).background(palette.surface, in: Circle())
                    }
                    .accessibilityLabel(language("Fit floor"))
                    .accessibilityHint(language("Resets zoom and stops following the Cube."))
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
                            .foregroundStyle(following ? palette.onAction : palette.accent)
                            .background(following ? palette.accent : palette.surface, in: Circle())
                    }
                    .disabled(target == nil)
                    .opacity(target == nil ? 0.42 : 1)
                    .accessibilityLabel(following ? language("Stop following robot") : language("Follow robot"))
                    .accessibilityAddTraits(following ? .isSelected : [])
                    .accessibilityHint(target == nil ? language("Waiting for a fresh position.") : language("Centres the map on fresh positions. Drag to stop following."))
                }
            }
            .foregroundStyle(palette.accent)
            .shadow(color: .black.opacity(0.10), radius: 7, y: 3).padding(16)
        }
    }
}

struct Dashboard: View {
    @Environment(\.sweepLanguage) private var language
    let frame: FloorFrame
    @Binding var showing: Bool
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize
    private var palette: Finish.Palette { finish.palette(scheme) }
    @AppStorage("sweep.showTrail") private var showTrail = true
    @State private var showRooms = true
    var loadReplay: ReplayLoader? = nil
    @State private var showingHistory = false
    #if SWEEP_WIDGETS
    @AppStorage("sweep.widgets") private var widgets = false
    #endif
    @State private var threeD = false
    @AppStorage("sweep.finish") private var finish: Finish = .cloud
    private func noticeView(_ notice: FloorFrame.MapNotice) -> some View {
        let message = VStack(spacing: 10) {
            Image(systemName: notice.symbol).font(.title)
                .foregroundStyle(palette.accent).frame(width: 58, height: 58)
                .background(palette.accent.opacity(0.09), in: Circle())
                .accessibilityHidden(true)
            Text(language(notice.title)).font(.title3.bold())
            Text(language(notice.detail)).foregroundStyle(palette.muted)
        }
        .accessibilityElement(children: .combine)
        .multilineTextAlignment(.center).frame(maxWidth: 320).padding(.horizontal, 18)
        .fixedSize(horizontal: false, vertical: true)
        return ViewThatFits(in: .vertical) {
            message
            ScrollView { message }
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var header: some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text(language("My home")).font(typeSize.isAccessibilitySize ? .title2.bold() : .largeTitle.bold())
                    .accessibilityAddTraits(.isHeader)
                if frame.mapNotice == nil {
                    Text(frame.mapSummary(in: language)).font(.subheadline).monospacedDigit()
                        .foregroundStyle(palette.muted)
                }
            }.fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if frame.mapNotice == nil && Home3DCamera.confirmed(frame) {
                Button {
                    threeD.toggle()
                } label: {
                    Text(language(threeD ? "2D" : "3D")).font(.headline)
                        .frame(minWidth: 46, minHeight: 46)
                        .background(palette.surface, in: Capsule())
                }
                .accessibilityLabel(language(threeD ? "Show flat map" : "Show 3D home"))
            }
            Menu {
                Button(language("Cleaning history"), systemImage: "calendar") { showingHistory = true }
                #if SWEEP_WIDGETS
                Toggle(language("Widgets and Live Activity"), isOn: $widgets)
                    .accessibilityHint(language("Shares status, battery and the last run with this phone’s Lock Screen."))
                #endif
                if !threeD || !Home3DCamera.confirmed(frame) {
                    Toggle(language("Room colours"),isOn:$showRooms)
                    Toggle(language("Recent positions · 5 min"), isOn: $showTrail)
                }
                LanguageMenu()
                Picker(language("Appearance"),selection:$finish) {
                    ForEach(Finish.allCases,id: \.self) { style in
                        Text(language(style.rawValue)).tag(style)
                    }
                }
            } label: {
                Image(systemName:"square.3.layers.3d").frame(width:46,height:46)
                    .foregroundStyle(palette.accent).background(palette.surface, in: Circle())
                    .shadow(color: .black.opacity(0.07), radius: 7, y: 3)
            }
            .accessibilityLabel(language("Cleaning history, map layers, language and appearance"))
            .accessibilityValue(language(finish.rawValue))
        }.padding(.horizontal, 22)
    }

    @ViewBuilder private func floorView(at date: Date) -> some View {
        if let notice = frame.mapNotice {
            noticeView(notice)
        } else if threeD && Home3DCamera.confirmed(frame) {
            Home3D(frame: frame, date: date).id(frame.floorVersion)
        } else {
            Plan(frame: frame, date: date, showTrail: showTrail, rooms: $showRooms, palette: palette)
                .id(frame.floorVersion)
        }
    }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { tick in
            let status = statusPanel(age: frame.age(tick.date),
                                     place: frame.room(at: tick.date)?.name ?? language("Position received"),
                                     stale: frame.statusIsStale(at: tick.date))
            GeometryReader { viewport in
                if typeSize >= .xxxLarge {
                    // Reserve room for the map even when the header or controls wrap.
                    ScrollView {
                        VStack(spacing: 12) {
                            header
                            floorView(at: tick.date).frame(height: max(270, viewport.size.height * 0.46))
                            status
                        }
                    }
                } else {
                    let wide = viewport.size.width > viewport.size.height && viewport.size.width >= 550
                    let layout = wide ? AnyLayout(HStackLayout(spacing: 0)) : AnyLayout(VStackLayout(spacing: 0))
                    layout {
                        VStack(spacing: 0) {
                            header
                            floorView(at: tick.date)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .frame(minHeight: wide ? 0 : min(240, viewport.size.height * 0.48))
                        ViewThatFits(in: .vertical) {
                            status.fixedSize(horizontal: false, vertical: true)
                            ScrollView { status }
                        }
                        .frame(width: wide ? min(340, viewport.size.width * 0.45) : nil)
                        .frame(maxHeight: wide ? nil : viewport.size.height * 0.52)
                    }
                }
            }
        }
        .background(palette.canvas.ignoresSafeArea())
        .foregroundStyle(palette.ink).tint(palette.accent)
        .sheet(isPresented: $showingHistory) {
            CleaningHistoryView(runs: frame.history?.runs, frame: frame, loadReplay: loadReplay)
                .id(frame.sessionEpoch)
        }
        #if SWEEP_WIDGETS
        .onChange(of: widgets) { _, enabled in
            if enabled { LiveUpdates.shared.receive(frame) }
            else { LiveUpdates.shared.clear() }
        }
        #endif
    }

    private func statusPanel(age: Int, place: String, stale: Bool) -> some View {
        let layout = typeSize >= .xxLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 8))
        let fresh = age < 15 && !stale
        let position = fresh ? place : (age >= 120 ? language("Position unavailable") : language("Last known position"))
        let updated = age >= 120 ? language("Waiting for the next reading") :
            (age == 0 ? language("Updated just now") :
             language.counted(age, "Updated {0} second ago", "Updated {0} seconds ago"))
        return VStack(alignment:.leading,spacing:16) {
            layout {
                VStack(alignment:.leading,spacing:4) {
                    Text("Yeedi Cube").font(.title2.bold()).accessibilityAddTraits(.isHeader)
                    Text(stale ? language("Waiting for status") : language.status(frame.state, label: frame.stateLabel))
                        .fixedSize(horizontal: false, vertical: true).foregroundStyle(palette.muted)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if !stale, let level = frame.battery, (0...100).contains(level) {
                    let number = level.formatted(.number.locale(language.locale))
                    ViewThatFits(in: .horizontal) {
                        Label((Double(level) / 100).formatted(.percent.locale(language.locale)),
                              systemImage: "battery.\(level/25*25)percent").fixedSize()
                        Text(language("Battery {0}%", number)).fixedSize(horizontal: false, vertical: true)
                    }
                    .foregroundStyle(palette.accent).monospacedDigit().layoutPriority(1)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(language("Battery"))
                    .accessibilityValue(language("{0} percent", number))
                }
            }
            HStack(spacing: 12) {
                if !typeSize.isAccessibilitySize {
                    Image(systemName: fresh ? "location.fill" : "clock")
                        .frame(width: 38, height: 38)
                        .foregroundStyle(fresh ? palette.accent : palette.muted)
                        .background(palette.canvas, in: Circle()).accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text(position).font(.headline)
                    Text(updated).font(.caption).foregroundStyle(palette.muted).monospacedDigit()
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(language("Cube position"))
            .accessibilityValue(position + ". " + updated)
            Button { showing = true } label: {
                Label(language(frame.mapNotice?.action ?? "Open controls"),
                      systemImage: frame.mapNotice == nil ? "slider.horizontal.3" : "arrow.right")
                    .font(.headline).multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 16).padding(.vertical, 12)
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .foregroundStyle(palette.onAction)
                    .background(palette.action, in: RoundedRectangle(cornerRadius: 27))
            }
            .accessibilityHint(language("Opens the control page, including Stop when enabled."))
        }
        .padding(typeSize.isAccessibilitySize ? 16 : 24)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 32))
        .shadow(color: .black.opacity(0.08),radius: 15,y: 6).padding(12)
    }
}

struct Home: View {
    @AppStorage("sweep.introSeen") private var introSeen = false
    @AppStorage("sweep.language") private var language = SweepLanguage.preferred()
    @State private var frame: FloorFrame?
    @State private var showing = true
    @State private var connection = PortalState.loading
    @State private var offline = false
    @State private var retry = 0
    @State private var replays = ReplaySource()
    @Environment(\.scenePhase) private var phase

    private func tip(_ symbol: String, _ title: String, _ detail: String) -> some View {
        Label {
            VStack(alignment: .leading, spacing: 5) {
                Text(title).font(.headline)
                Text(detail).foregroundStyle(.secondary)
            }
        } icon: {
            Image(systemName: symbol).foregroundStyle(.tint).accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
    }

    private var welcome: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Image(systemName: "house.and.flag.fill").foregroundStyle(.tint)
                    .font(.largeTitle).accessibilityHidden(true)
                LanguageMenu()
                Text(language("Welcome to Sweep")).font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
                tip("person.crop.circle", language("Connect your Cube"),
                    language("Sign in on the hosted page with your Yeedi account and choose your region."))
                tip("map", language("Find your way around"),
                    language("The map appears when your Cube shares a floor. Open controls to return to the page."))
                tip("eye", language("Supervise cleaning"),
                    language("Keep the Cube in sight. If Sweep loses contact, use the button on the Cube to stop it."))
            }
            .fixedSize(horizontal: false, vertical: true)
            .padding(24).frame(maxWidth: 560)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 8) {
                Button { introSeen = true } label: {
                    Text(language("Continue to Sweep")).font(.headline)
                        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.borderedProminent)
                .accessibilityHint(language("Opens the sign-in page without starting a cleaning."))
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 24) { links }.fixedSize()
                    VStack(spacing: 4) { links }
                }
                .frame(maxWidth: .infinity)
            }
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 24).padding(.vertical, 12)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity).background(.regularMaterial)
        }
    }

    @ViewBuilder private var links: some View {
        Link(language("Privacy"), destination: SweepLinks.privacy).frame(minHeight: 44)
        Link(language("Support"), destination: SweepLinks.support).frame(minHeight: 44)
    }

    @ViewBuilder private func connectionBar(_ note: String) -> some View {
        HStack(spacing: 12) {
            if connection == .retrying && !offline {
                ProgressView().accessibilityHidden(true)
            }
            Text(note).font(.subheadline.bold()).frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.updatesFrequently)
            if connection == .failed {
                Button(language("Try again")) {
                    frame = nil
                    showing = true
                    connection = .retrying
                    retry += 1
                }
                .frame(minHeight: 44)
                .accessibilityHint(language("Reopens Sweep. No cleaning command will be repeated."))
            }
        }
        .padding(.horizontal).padding(.vertical, 6)
        .background(.regularMaterial)
        .onChange(of: note, initial: true) { _, message in
            if phase == .active { UIAccessibility.post(notification: .announcement, argument: message) }
        }
    }

    private var session: some View {
        ZStack {
            VStack(spacing: 0) {
                if showing && frame != nil {
                    Button(language("Back to map"), systemImage: "chevron.left") { showing = false }
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).padding(.horizontal)
                }
                Portal(frame: $frame, showing: $showing, connection: $connection, offline: $offline, replays: replays, language: $language).id(retry)
            }
            .allowsHitTesting(showing).accessibilityHidden(!showing)
            if let frame, !showing {
                Dashboard(frame: frame.displayed(disconnected: offline || connection != .ready), showing: $showing,
                          loadReplay: { run, version, session in
                              await replays.read(run, version: version, session: session)
                          })
            }
        }
        // A failed status read must never cover the Stop control or reload an edit.
        .safeAreaInset(edge: .top, spacing: 0) {
            TimelineView(.periodic(from: .now, by: 1)) { tick in
                let lost = frame.map { tick.date.timeIntervalSince($0.received) >= 15 } ?? false
                if let note = connection.notice(offline: offline, heartbeatLost: lost) {
                    connectionBar(language(note))
                }
            }
        }
    }

    var body: some View {
        Group {
            if introSeen { session } else { welcome }
        }
        .environment(\.locale, language.locale)
        .environment(\.sweepLanguage, language)
        .accessibilityHidden(phase != .active)
        .overlay { if phase != .active { Color.black.ignoresSafeArea() } }
    }
}

@main struct SweepApp: App {
    var body: some Scene { WindowGroup { Home() } }
}
