import Foundation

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
    let floorVersion: Int?
    let state: String
    let battery: Int?
    let location: Fix?
    let walls: [[[Double]]]
    let rooms: [Room]
    var received = Date()
    enum CodingKeys: String, CodingKey { case trail, floorVersion, state, battery, location, walls, rooms }
    func age(_ now: Date) -> Int {
        guard let location else { return 120 }
        return Int(min(120, max(0, now.timeIntervalSince(received) + location.age / 1000)))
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
    func room(at now: Date) -> Room? {
        guard age(now) < 15, let fix = location else { return nil }
        return room(containing: CGPoint(x: fix.x, y: fix.y))
    }

    func room(containing fix: CGPoint) -> Room? {
        let fx = Double(fix.x), fy = Double(fix.y)
        var match: Room?
        for room in rooms where room.points.count >= 3 {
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
                match = room
            }
        }
        return match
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
