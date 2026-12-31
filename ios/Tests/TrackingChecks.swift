import Foundation

@main
struct TrackingChecks {
    static func main() throws {
        let sample = """
        {"state":"cleaning","location":{"x":2,"y":3,"age":1000},"walls":[],
         "rooms":[{"name":"Study","anchor":{"x":3,"y":3,"width":4},
                   "points":[[0,0],[5,0],[5,5],[0,5]]}]}
        """
        func read(_ json: String) throws -> FloorFrame {
            try JSONDecoder().decode(FloorFrame.self, from: Data(json.utf8))
        }
        let old = try read(sample)
        precondition(old.isValid && old.trail == nil && old.rooms.first?.area == nil)
        precondition(old.room(at: old.received)?.name == "Study")
        precondition(old.room(at: old.received.addingTimeInterval(14)) == nil)
        precondition(old.age(old.received.addingTimeInterval(119)) == 120)
        for x in [0, 5, 6] {
            let edge = try read(sample.replacingOccurrences(of: "\"x\":2", with: "\"x\":\(x)"))
            precondition(edge.room(at: edge.received) == nil)
        }
        let prefix = """
        {"floorVersion":3,"trail":[{"x":1,"y":2,"age":299000}],
        """
        let latest = try read(prefix + String(sample.dropFirst()))
        precondition(latest.isValid && latest.recent(at: latest.received).count == 1)
        precondition(latest.recent(at: latest.received.addingTimeInterval(1)).isEmpty)
        let bad = try read(sample.replacingOccurrences(of: "[5,5]", with: "[5]"))
        precondition(!bad.isValid)
        print("Tracking checks passed")
    }
}
