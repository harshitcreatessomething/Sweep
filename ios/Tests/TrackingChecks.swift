import Foundation
import CoreGraphics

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
        precondition(old.mapNotice == nil)
        let empty = #"{"state":"Idle","walls":[],"rooms":[]}"#
        let legacy = try read(empty)
        precondition(legacy.mapNotice?.title == "Waiting for a map")
        for (state, action) in [
            ("editing", "Return to editor"), ("saved", "View saved map"),
            ("coverage", "View coverage"), ("waiting", "Open controls"),
            ("future", "Open controls")
        ] {
            let notice = try read("""
            {"mapState":"\(state)","state":"Idle","walls":[],"rooms":[]}
            """)
            precondition(notice.isValid && notice.mapNotice?.action == action)
            precondition(notice.recentRooms(at: notice.received).isEmpty)
            precondition(notice.mapNotice?.detail.isEmpty == false)
        }
        let stale = try read(#"{"statusAgeMs":76000,"# + String(sample.dropFirst()))
        precondition(stale.statusIsStale(at: stale.received))
        precondition(!old.statusIsStale(at: old.received))
        precondition(old.statusIsStale(at: old.received.addingTimeInterval(15)))
        precondition(PortalState.ready.notice(offline: true, heartbeatLost: false) == "Offline")
        precondition(PortalState.ready.notice(offline: false, heartbeatLost: true) == "Reconnecting…")
        precondition(PortalState.ready.notice(offline: false, heartbeatLost: false) == nil)
        precondition(PortalState.retrying.notice(offline: false, heartbeatLost: false) == "Reconnecting…")
        precondition(PortalState.failed.notice(offline: false, heartbeatLost: false) != nil)
        let restored = try read(#"{"mapState":"ready","# + String(sample.dropFirst()))
        precondition(restored.mapNotice == nil && restored.rooms == old.rooms)
        let wallsOnly = try read(#"{"state":"Idle","walls":[[[0,0],[0,2]]],"rooms":[]}"#)
        precondition(wallsOnly.mapNotice == nil)
        precondition(old.mapSummary == "1 room · No wall data")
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
        let layout = FloorProjection(frame: old, size: CGSize(width: 356, height: 356),
                                     zoom: 2, focus: CGPoint(x: 2.25, y: 2.75),
                                     offset: CGSize(width: 20, height: -6),
                                     drag: CGSize(width: 5, height: 4))!
        let touch = CGPoint(x: 173, y: 146)
        precondition(layout.project(2, 3) == touch)
        precondition(layout.floorPoint(touch) == CGPoint(x: 2, y: 3))
        precondition(old.room(containing: layout.floorPoint(touch))?.name == "Study")
        precondition(old.room(containing: layout.floorPoint(layout.project(5, 2))) == nil)
        let overlap = try read(sample.replacingOccurrences(of: #""rooms":["#, with: """
        "rooms":[{"name":"Tiny","anchor":{"x":2,"y":3,"width":1},"area":0.7,
                  "points":[[1,2],[3,2],[3,4],[1,4]]},
        """))
        precondition(overlap.room(containing: CGPoint(x: 2, y: 3)) == nil)
        precondition(overlap.room(containing: CGPoint(x: 4, y: 4))?.name == "Study")
        precondition(overlap.directory("  tINy  ") == [0])
        precondition(overlap.directory("") == [0, 1])
        precondition(overlap.directory("unreported").isEmpty)
        let size = CGSize(width: 356, height: 452)
        let tiny = overlap.rooms[0]
        let camera = overlap.camera(for: tiny, size: size)!
        precondition(camera.centre == CGPoint(x: 2, y: 3) && camera.zoom == 2.5)
        precondition(old.camera(for: tiny, size: size) == nil)
        let flat = try read(sample.replacingOccurrences(of: "[5,5],[0,5]", with: "[3,0],[1,0]"))
        precondition(flat.directory("").isEmpty)
        precondition(flat.camera(for: flat.rooms[0], size: size) == nil)
        let history = """
        {"floorVersion":3,"trail":[
          {"x":2,"y":2,"age":90000},{"x":6,"y":4,"age":4000},
          {"x":3,"y":3,"age":14000},{"x":7,"y":3,"age":400000},
          {"x":5,"y":3,"age":500},{"x":12,"y":2,"age":100}],
         "state":"cleaning","walls":[],
         "rooms":[{"name":"Office","anchor":{"x":2,"y":3,"width":4},
                   "points":[[0,0],[5,0],[5,5],[0,5]]},
                  {"name":"Office","anchor":{"x":8,"y":3,"width":4},
                   "points":[[5,0],[10,0],[10,5],[5,5]]}]}
        """
        let visits = try read(history)
        precondition(visits.recentRooms(at: visits.received) == [
            .init(index: 1, secondsAgo: 4), .init(index: 0, secondsAgo: 14)
        ])
        precondition(visits.recentRooms(at: visits.received.addingTimeInterval(286)) == [
            .init(index: 1, secondsAgo: 290)
        ])
        precondition(visits.recentRooms(at: visits.received.addingTimeInterval(296)).isEmpty)
        let unconfirmed = try read(history.replacingOccurrences(of: #""floorVersion":3"#, with: #""floorVersion":0"#))
        precondition(unconfirmed.recentRooms(at: unconfirmed.received).isEmpty)
        let ambiguous = try read(prefix + String(sample.replacingOccurrences(of: #""rooms":["#, with: """
        "rooms":[{"name":"Ambiguous","anchor":{"x":2,"y":2,"width":3},
                  "points":[[0,0],[4,0],[4,4],[0,4]]},
        """).dropFirst()))
        precondition(ambiguous.recentRooms(at: ambiguous.received).isEmpty)
        print("Tracking checks passed")
    }
}
