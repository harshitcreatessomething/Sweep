import Foundation

struct FloorFrame: Decodable {
    struct Fix: Decodable {
        let x, y, age: Double
    }
    struct Anchor: Decodable { let x, y, width: Double }
    struct Room: Decodable {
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
        var match: Room?
        for room in rooms where room.points.count >= 3 {
            var previous = room.points[room.points.count - 1]
            var inside = false
            for point in room.points {
                guard previous.count == 2, point.count == 2 else { return nil }
                let x = point[0], y = point[1]
                let dx = previous[0] - x, dy = previous[1] - y
                let cross = (fix.x - x) * dy - (fix.y - y) * dx
                if abs(cross) < 1e-8,
                   (min(x, previous[0])...max(x, previous[0])).contains(fix.x),
                   (min(y, previous[1])...max(y, previous[1])).contains(fix.y) { return nil }
                if (y > fix.y) != (previous[1] > fix.y), fix.x < x + dx * (fix.y - y) / dy {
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
