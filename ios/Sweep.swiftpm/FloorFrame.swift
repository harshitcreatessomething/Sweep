import Foundation
import CoreGraphics

struct FloorFrame: Decodable {
    struct Fix: Decodable {
        let x, y, age: Double
    }
    struct Anchor: Decodable, Equatable { let x, y, width: Double }
    struct Room: Decodable, Equatable {
        let anchor: Anchor
        let name: String
        let area: Double?
        let points: [[Double]]
    }
    let trail: [Fix]?
    let history: CleaningHistory?
    let replays: ReplayCatalog?
    var sessionEpoch = UUID()
    let floorVersion: Int?
    // Older hosts omit this field. Unknown values must not discard the whole frame.
    let mapState: String?
    let state: String
    let activity: String?
    // Current hosts identify the status separately from any user-named rooms.
    let stateLabel: String?
    let battery: Int?
    let location: Fix?
    let walls: [[[Double]]]
    let rooms: [Room]
    let statusAgeMs: Double?
    private var disconnected = false
    var received = Date()
    enum CodingKeys: String, CodingKey { case trail, history, replays, floorVersion, mapState, state, activity, stateLabel, battery, location, walls, rooms, statusAgeMs }
    // A bad or legacy catalog must never suppress a useful live floor.
    struct ReplayCatalog: Decodable {
        let ids: [Int64]
        init(from decoder: Decoder) throws {
            guard let raw = try? [Int64](from: decoder), raw.count <= 6,
                  raw.allSatisfy({ $0 > 0 }), Set(raw).count == raw.count else {
                ids = []
                return
            }
            ids = raw
        }
    }

    var replayIDs: [Int64] {
        guard !disconnected, (floorVersion ?? 0) > 0, let rows = history?.runs,
              !["editing", "saved"].contains(mapState ?? "") else { return [] }
        return (replays?.ids ?? []).filter { id in rows.contains { $0.at == id } }
    }

    func age(_ now: Date) -> Int {
        guard !disconnected, let location else { return 120 }
        return Int(min(120, max(0, now.timeIntervalSince(received) + location.age / 1000)))
    }

    func mapSummary(in language: SweepLanguage) -> String {
        let count = rooms.count
        let label = language.counted(count, "{0} room", "{0} rooms")
        let wallsLabel = walls.isEmpty ? language("No wall data") : language("Reported walls")
        return count == 0 ? wallsLabel : label + " · " + wallsLabel
    }

    struct MapNotice {
        let title, detail, action, symbol: String
    }

    // Offer only a return to the same WebKit session. No draft, coverage
    // coordinates or previous map are needed to explain an empty frame.
    var mapNotice: MapNotice? {
        guard rooms.isEmpty && walls.isEmpty else { return nil }
        switch mapState ?? "" {
        case "editing":
            return MapNotice(title: "Room edit in progress",
                detail: "Save or cancel your edit to see the live map again.",
                action: "Return to editor", symbol: "square.and.pencil")
        case "saved":
            return MapNotice(title: "Saved map available",
                detail: "Live positions will appear once your Cube confirms this floor.",
                action: "View saved map", symbol: "map")
        case "coverage":
            return MapNotice(title: "Coverage available",
                detail: "See where your Cube travelled while you wait for room outlines.",
                action: "View coverage", symbol: "point.topleft.down.to.point.bottomright.curvepath")
        default:
            return MapNotice(title: "Waiting for a map",
                detail: "Room outlines and walls will appear when your Cube reports them.",
                action: "Open controls", symbol: "square.dashed")
        }
    }

    var isValid: Bool {
        func coordinate(_ value: Double) -> Bool { abs(value) < 1_000_000 }
        func validFix(_ point: Fix) -> Bool {
            coordinate(point.x) && coordinate(point.y) && point.age >= 0 && point.age.isFinite
        }
        guard location.map(validFix) ?? true, (trail?.count ?? 0) <= 100,
              trail?.allSatisfy(validFix) ?? true else { return false }
        return rooms.allSatisfy {
            coordinate($0.anchor.x) && coordinate($0.anchor.y) && $0.anchor.width.isFinite
        } && (walls + rooms.map(\.points)).allSatisfy { line in
            line.allSatisfy { $0.count == 2 && $0.allSatisfy(coordinate) }
        }
    }

    func recent(at now: Date) -> [Fix] {
        guard let floorVersion, floorVersion > 0, let trail else { return [] }
        let elapsed = max(0, now.timeIntervalSince(received)) * 1000
        return trail.filter { $0.age + elapsed < 300_000 }
    }

    // Room membership is only a display hint. Shared boundaries and overlaps are ambiguous.
    // A fast position poll can arrive while the shared status check is stale.
    // The last dot is still useful, but cannot drive live follow or a room announcement.
    func currentFix(at now: Date) -> Fix? {
        guard age(now) < 15, !statusIsStale(at: now) else { return nil }
        return location
    }

    func room(at now: Date) -> Room? {
        guard let fix = currentFix(at: now) else { return nil }
        return room(containing: CGPoint(x: fix.x, y: fix.y))
    }

    func room(containing fix: CGPoint) -> Room? {
        roomIndex(containing: fix).map { rooms[$0] }
    }

    private func roomIndex(containing fix: CGPoint) -> Int? {
        let fx = Double(fix.x), fy = Double(fix.y)
        var match: Int?
        for (index, room) in rooms.enumerated() where room.points.count >= 3 {
            var previous = room.points[room.points.count - 1]
            var inside = false
            for point in room.points {
                guard previous.count == 2, point.count == 2 else { return nil }
                let x = point[0], y = point[1]
                let dx = previous[0] - x, dy = previous[1] - y
                let cross = (fx - x) * dy - (fy - y) * dx
                if abs(cross) < 1e-8,
                   (min(x, previous[0])...max(x, previous[0])).contains(fx),
                   (min(y, previous[1])...max(y, previous[1])).contains(fy) { return nil }
                if (y > fy) != (previous[1] > fy), fx < x + dx * (fy - y) / dy {
                    inside.toggle()
                }
                previous = point
            }
            if inside {
                guard match == nil else { return nil }
                match = index
            }
        }
        return match
    }
}

// A history update is independent of the map. An older or malformed history
// should leave the live frame usable without showing an invented empty list.
struct CleaningHistory: Decodable {
    struct Run: Decodable {
        let at: Int64
        let seconds, area: Double?
        let rooms: [String]
        let partial, observed: Bool
        let spot: Bool?
        var date: Date { Date(timeIntervalSince1970: Double(at) / 1000) }
        var minutes: Double? { seconds.map { $0 / 60 } }

        var isValid: Bool {
            // Bound the calendar to years through 9999. Match the host's metric limits.
            guard (1...253_402_300_799_999).contains(at), rooms.count <= 80,
                  !observed || (seconds ?? 0) > 0,
                  seconds.map({ $0 >= 0 && $0 < 1e12 }) ?? true,
                  area.map({ $0 >= 0 && $0 < 1e12 }) ?? true else { return false }
            return rooms.allSatisfy { id in
                (1...8).contains(id.utf8.count) && id.utf8.allSatisfy { (48...57).contains($0) }
            }
        }
    }

    let runs: [Run]?
    init(from decoder: Decoder) throws {
        guard var rows = try? decoder.unkeyedContainer(), let count = rows.count, count <= 30 else {
            runs = nil
            return
        }
        var valid: [Run] = []
        while !rows.isAtEnd {
            guard let row = try? rows.decode(Run.self), row.isValid else {
                runs = nil
                return
            }
            valid.append(row)
        }
        runs = valid.sorted { $0.at > $1.at }
    }
}

extension FloorFrame {
    struct Sighting: Equatable {
        let index: Int
        let secondsAgo: Int
    }

    // One row per outline, newest sample first. A label can belong to more
    // than one room. Never infer a visit between dots or across an overlap.
    func recentRooms(at now: Date) -> [Sighting] {
        let elapsed = max(0, now.timeIntervalSince(received))
        let samples = recent(at: now).sorted { $0.age < $1.age }
        var seen = Set<Int>()
        var rows: [Sighting] = []
        for sample in samples {
            if seen.count == rooms.count { break }
            guard let index = roomIndex(containing: CGPoint(x: sample.x, y: sample.y)),
                  seen.insert(index).inserted else { continue }
            rows.append(Sighting(index: index, secondsAgo: Int(elapsed + sample.age / 1000)))
        }
        return rows
    }
}

// Drawing and touch input share the same origin, scale and flipped vertical axis.
struct FloorProjection {
    let unit: CGFloat
    let origin: CGPoint
    let centre: CGPoint

    init?(frame: FloorFrame, size: CGSize, zoom: CGFloat, focus: CGPoint?, offset: CGSize, drag: CGSize) {
        let points = (frame.walls + frame.rooms.map(\.points)).flatMap { $0 }
        let xs = points.map { $0[0] }, ys = points.map { $0[1] }
        guard let left = xs.min(), let right = xs.max(),
              let top = ys.max(), let bottom = ys.min() else { return nil }
        let fitX = (size.width - 56) / max(1, CGFloat(right-left))
        let fitY = (size.height - 56) / max(1, CGFloat(top-bottom))
        unit = max(0.000001, min(fitX, fitY)) * min(5, max(1, zoom))
        centre = focus ?? CGPoint(x:(left+right)/2, y:(top+bottom)/2)
        origin = CGPoint(x: size.width/2 + offset.width + drag.width,
                         y: size.height/2 + offset.height + drag.height)
    }

    func project(_ x: Double, _ y: Double) -> CGPoint {
        CGPoint(x: origin.x + (CGFloat(x) - centre.x) * unit,
                y: origin.y - (CGFloat(y) - centre.y) * unit)
    }

    func floorPoint(_ p: CGPoint) -> CGPoint {
        CGPoint(x: centre.x + (p.x - origin.x) / unit,
                y: centre.y - (p.y - origin.y) / unit)
    }
}

extension FloorFrame.Room {
    // A label anchor alone is not a room. Require an outline enclosing some area.
    var bounds: CGRect? {
        guard points.count >= 3, var last = points.last, last.count == 2 else { return nil }
        var left = last[0], right = last[0], bottom = last[1], top = last[1]
        var twiceArea = 0.0
        for p in points {
            guard p.count == 2 else { return nil }
            left = min(left, p[0])
            right = max(right, p[0])
            bottom = min(bottom, p[1])
            top = max(top, p[1])
            twiceArea += last[0] * p[1] - p[0] * last[1]
            last = p
        }
        guard twiceArea.isFinite, abs(twiceArea) > 0 else { return nil }
        return CGRect(x: left, y: bottom, width: right - left, height: top - bottom)
    }
}

extension FloorFrame {
    func directory(_ query: String) -> [Int] {
        let text = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return rooms.indices.filter { index in
            let room = rooms[index]
            return (text.isEmpty || room.name.localizedStandardContains(text)) && room.bounds != nil
        }
    }

    func camera(for room: Room, size: CGSize) -> (centre: CGPoint, zoom: CGFloat)? {
        guard rooms.contains(room), let bounds = room.bounds,
              let floor = FloorProjection(frame: self, size: size, zoom: 1, focus: nil,
                                          offset: .zero, drag: .zero) else { return nil }
        let horizontal = (size.width - 48) / bounds.width
        let vertical = (size.height - 152) / bounds.height
        let zoom = min(5, max(1, min(horizontal, vertical) / floor.unit))
        return (CGPoint(x: bounds.midX, y: bounds.midY), zoom)
    }
}

enum PortalState {
    case loading, ready, interrupted, retrying, failed

    func notice(offline: Bool, heartbeatLost: Bool) -> String? {
        if offline { return "Offline" }
        switch self {
        case .loading: return "Connecting to Sweep…"
        case .failed: return "Can’t reach Sweep"
        case .interrupted, .retrying: return "Reconnecting…"
        case .ready: return heartbeatLost ? "Reconnecting…" : nil
        }
    }
}

extension FloorFrame {
    func displayed(disconnected: Bool) -> Self {
        var copy = self
        copy.disconnected = disconnected
        return copy
    }

    func statusIsStale(at date: Date) -> Bool {
        let elapsed = date.timeIntervalSince(received)
        // The page refreshes every five seconds. The shared robot check may take a minute.
        return disconnected || elapsed < 0 || elapsed >= 15 || (statusAgeMs ?? 0) < 0 ||
            (statusAgeMs ?? 0) + elapsed * 1000 >= 75_000
    }
}
