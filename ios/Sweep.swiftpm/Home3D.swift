import Foundation
import CoreGraphics

// Orthographic camera. World coordinates are millimetres, +y up the map, +z above it.
// The cutaway height is illustrative. The Cube reports horizontal positions only.
struct Home3DCamera {
    static let homeAngle = 22.0
    static let rise = 1_000.0
    static let pitch = 52.0 * Double.pi / 180
    struct Wall {
        let start, end: [Double]
        let depth: Double
    }
    let walls: [Wall]
    let scale: Double
    private let cosine, sine, midX, midY: Double
    private let origin: CGPoint

    static func confirmed(_ frame: FloorFrame) -> Bool {
        (frame.floorVersion ?? 0) > 0 && !["editing", "saved", "waiting"].contains(frame.mapState ?? "")
    }

    init?(frame: FloorFrame, size: CGSize, angle: Double, zoom: Double, focus: FloorFrame.Room? = nil) {
        guard Self.confirmed(frame), frame.isValid, angle.isFinite, zoom.isFinite,
              size.width.isFinite, size.height.isFinite, size.width > 0, size.height > 0 else { return nil }
        let radians = angle.truncatingRemainder(dividingBy: 360) * .pi / 180
        let c = cos(radians), s = sin(radians)
        var left = Double.infinity, right = -Double.infinity
        var bottom = Double.infinity, top = -Double.infinity
        func observe(_ p: [Double], height: Double = 0) {
            let x = p[0] * c - p[1] * s
            let y = (p[0] * s + p[1] * c) * sin(Self.pitch)
            left = min(left, x)
            right = max(right, x)
            bottom = min(bottom, y)
            top = max(top, y + height * cos(Self.pitch))
        }
        for room in frame.rooms where room.bounds != nil {
            for point in room.points { observe(point) }
        }
        // Only consecutive points within a reported polyline form a wall. Never
        // close an opening or turn a named area's dividing line into a wall.
        var segments: [Wall] = []
        for wall in frame.walls {
            for (a, b) in zip(wall, wall.dropFirst()) where a != b {
                observe(a, height: Self.rise)
                observe(b, height: Self.rise)
                let depth = ((a[0] + b[0]) * s + (a[1] + b[1]) * c) / 2
                segments.append(Wall(start: a, end: b, depth: depth))
            }
        }
        guard left.isFinite else { return nil }
        walls = segments.sorted { $0.depth > $1.depth }
        cosine = c
        sine = s
        let w = Double(size.width), h = Double(size.height)
        let margin = min(22, min(w, h) * 0.1)
        let fit = min((w - 2 * margin) / max(1, right - left),
                      (h - 2 * margin) / max(1, top - bottom))
        scale = fit * min(4, max(1, zoom))
        origin = CGPoint(x: size.width / 2, y: size.height / 2)
        if let focus, frame.rooms.contains(focus), focus.bounds != nil {
            midX = focus.anchor.x * c - focus.anchor.y * s
            midY = (focus.anchor.x * s + focus.anchor.y * c) * sin(Self.pitch)
        } else {
            midX = (left + right) / 2
            midY = (top + bottom) / 2
        }
    }

    func project(_ x: Double, _ y: Double, height: Double = 0) -> CGPoint {
        let horizontal = x * cosine - y * sine
        let vertical = (x * sine + y * cosine) * sin(Self.pitch) + height * cos(Self.pitch)
        return CGPoint(x: origin.x + CGFloat((horizontal - midX) * scale),
                       y: origin.y - CGFloat((vertical - midY) * scale))
    }

    enum Marker { case recent, lastKnown, hidden }
    static func marker(_ frame: FloorFrame, at date: Date) -> Marker {
        guard confirmed(frame), frame.location != nil, date >= frame.received else { return .hidden }
        let age = frame.age(date)
        guard age < 120 else { return .hidden }
        guard frame.statusAgeMs != nil, frame.currentFix(at: date) != nil else { return .lastKnown }
        return .recent
    }
}

#if os(iOS)
import SwiftUI

struct Home3D: View {
    let frame: FloorFrame
    @Environment(\.sweepLanguage) private var language
    let date: Date
    @AppStorage("sweep.finish") private var finish: Finish = .cloud
    @Environment(\.colorScheme) private var scheme
    @State private var angle = Home3DCamera.homeAngle
    @State private var zoom = 1.0
    @State private var focus: FloorFrame.Room?
    @State private var browsing = false
    @GestureState private var turn = 0.0
    @GestureState private var pinch = 1.0
    private var palette: Finish.Palette { finish.palette(scheme) }
    private var marker: Home3DCamera.Marker { Home3DCamera.marker(frame, at: date) }
    private var position: String {
        switch marker {
        case .recent: return frame.room(at: date).map { language("Cube in {0}", $0.name) } ?? language("Position received")
        case .lastKnown: return language("Last known position")
        case .hidden: return language("Position unavailable")
        }
    }

    private func fit() {
        angle = Home3DCamera.homeAngle
        zoom = 1
        focus = nil
    }
    private func changeZoom(_ value: Double) {
        zoom = min(4, max(1, value))
        if zoom == 1 { focus = nil }
    }

    private func draw(_ context: inout GraphicsContext, size: CGSize) {
        guard let camera = Home3DCamera(frame: frame, size: size, angle: angle + turn,
                                        zoom: zoom * pinch, focus: focus) else { return }
        let colours = palette
        let current = marker == .recent ? frame.room(at: date) : nil
        var labels: [(FloorFrame.Room, Path)] = []
        for (i, room) in frame.rooms.enumerated() where room.bounds != nil {
            var path = Path()
            path.addLines(room.points.map { camera.project($0[0], $0[1]) })
            path.closeSubpath()
            let colour = room == current ? colours.currentRoom : colours.rooms[i % colours.rooms.count]
            context.fill(path, with: .color(colour))
            context.stroke(path, with: .color(colours.surface), lineWidth: 1)
            if room == focus { context.stroke(path, with: .color(colours.accent), lineWidth: 2) }
            labels.append((room, path))
        }

        // Back to front. Shade upright surfaces by orientation and leave the
        // two ends of every cap square, so the stroke cannot span a doorway.
        for wall in camera.walls {
            let a = camera.project(wall.start[0], wall.start[1])
            let b = camera.project(wall.end[0], wall.end[1])
            let c = camera.project(wall.end[0], wall.end[1], height: Home3DCamera.rise)
            let d = camera.project(wall.start[0], wall.start[1], height: Home3DCamera.rise)
            var face = Path()
            face.addLines([a, b, c, d])
            face.closeSubpath()
            let shade = abs(b.x - a.x) > abs(b.y - a.y) ? 0.34 : 0.55
            context.fill(face, with: .color(colours.surface))
            context.fill(face, with: .color(colours.muted.opacity(shade)))
            var cap = Path()
            cap.addLines([d, c])
            context.stroke(cap, with: .color(colours.ink),
                           style: StrokeStyle(lineWidth: min(6, max(1.5, CGFloat(camera.scale * 120))), lineCap: .butt))
        }

        var reserved: [CGRect] = []
        if marker != .hidden, let fix = frame.location {
            let p = camera.project(fix.x, fix.y)
            let fresh = marker == .recent
            let tint = fresh ? colours.accent : colours.muted
            reserved.append(CGRect(x: p.x - 18, y: p.y - 18, width: 36, height: 36))
            let ring = Path(ellipseIn: CGRect(x: p.x - 11, y: p.y - 11, width: 22, height: 22))
            context.fill(ring, with: .color(colours.surface))
            context.stroke(ring, with: .color(tint),
                           style: StrokeStyle(lineWidth: 2.5, dash: fresh ? [] : [4, 3]))
            if fresh {
                context.fill(Path(ellipseIn: CGRect(x: p.x - 5, y: p.y - 5, width: 10, height: 10)),
                             with: .color(tint))
            }
        }
        let viewport = CGRect(origin: .zero, size: size)
        for (room, path) in labels {
            let centre = camera.project(room.anchor.x, room.anchor.y)
            let text = context.resolve(Text(room.name).font(.caption.bold()).foregroundColor(colours.ink))
            let measured = text.measure(in: CGSize(width: 500, height: 100))
            let box = CGRect(x: centre.x - measured.width / 2, y: centre.y - measured.height / 2,
                             width: measured.width, height: measured.height).insetBy(dx: -3, dy: -2)
            guard viewport.contains(box), !reserved.contains(where: { $0.intersects(box) }),
                  path.contains(centre), path.contains(CGPoint(x: box.minX, y: centre.y)),
                  path.contains(CGPoint(x: box.maxX, y: centre.y)) else { continue }
            reserved.append(box)
            context.fill(Path(roundedRect: box, cornerRadius: 4), with: .color(colours.surface.opacity(0.90)))
            context.draw(text, at: centre)
        }
    }

    private func control(_ icon: String, _ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 17, weight: .semibold))
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }.accessibilityLabel(language(title))
    }

    private var map: some View {
        Canvas { context, size in draw(&context, size: size) }
            .clipped().contentShape(Rectangle())
            .gesture(DragGesture().updating($turn) { value, state, _ in
                state = Double(value.translation.width) * 0.6
            }.onEnded { angle += Double($0.translation.width) * 0.6 })
            .simultaneousGesture(MagnifyGesture().updating($pinch) { value, state, _ in
                state = Double(value.magnification)
            }.onEnded { changeZoom(zoom * Double($0.magnification)) })
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(language("3D floor plan. Wall heights are illustrative."))
            .accessibilityValue(position + ". " + language("Zoom {0} percent", Int(zoom * 100).formatted(.number.locale(language.locale))))
            .accessibilityHint(language("Swipe up or down to rotate. Choose Rooms for names and sizes."))
            .accessibilityAdjustableAction { direction in
                switch direction {
                case .increment: angle += 30
                case .decrement: angle -= 30
                @unknown default: break
                }
            }
    }

    var body: some View {
        VStack(spacing: 4) {
            if Home3DCamera.confirmed(frame), frame.mapNotice == nil {
                map
                    .overlay(alignment: .topLeading) {
                        if !frame.directory("").isEmpty {
                            control("list.bullet", "Rooms") { browsing = true }
                                .background(palette.surface, in: Circle()).padding(6)
                        }
                    }
                    .overlay(alignment: .bottom) {
                        if marker == .lastKnown {
                            Text(language("Last known position")).font(.caption.bold())
                                .foregroundStyle(palette.ink).padding(5)
                                .background(palette.surface, in: Capsule()).accessibilityHidden(true)
                        }
                    }
                HStack(spacing: 2) {
                    control("rotate.left", "Rotate left") { angle += 30 }
                    control("rotate.right", "Rotate right") { angle -= 30 }
                    control("arrow.up.left.and.arrow.down.right", "Fit floor", action: fit)
                    control("minus.magnifyingglass", "Zoom out") { changeZoom(zoom - 0.5) }.disabled(zoom <= 1)
                    control("plus.magnifyingglass", "Zoom in") { changeZoom(zoom + 0.5) }.disabled(zoom >= 4)
                }
                .background(palette.surface, in: Capsule()).padding(.bottom, 4)
            } else {
                Text(language("Waiting for a confirmed floor.")).foregroundStyle(palette.muted)
            }
        }
        .foregroundStyle(palette.accent)
        .sheet(isPresented: $browsing) {
            RoomDirectory(frame: frame, palette: palette, selected: focus, date: date, recentOnly: false) { room in
                guard frame.rooms.contains(room) else { return }
                focus = room
                zoom = 2
            }
        }
        .onChange(of: frame.floorVersion) { _, _ in browsing = false; fit() }
        .onChange(of: frame.rooms) { _, rooms in
            if let focus, !rooms.contains(focus) { fit() }
            if rooms.isEmpty { browsing = false }
        }
    }
}
#endif
