import Foundation
import CoreGraphics

@main
struct Home3DChecks {
    static func main() throws {
        // A reported wall stops either side of a doorway. The shared edge of
        // the two named areas has no corresponding wall.
        let fixture = """
        {"floorVersion":7,"mapState":"ready","state":"Idle","statusAgeMs":300,
         "location":{"x":1000,"y":1000,"age":1000},
         "walls":[[[0,0],[0,0],[1600,0]],[[2400,0],[4000,0],[4000,3000]]],
         "rooms":[{"name":"Desk","anchor":{"x":1000,"y":1500,"width":2000},
                   "points":[[0,0],[2000,0],[2000,3000],[0,3000],[0,0]]},
                  {"name":"Sofa","anchor":{"x":3000,"y":1500,"width":2000},
                   "points":[[2000,0],[4000,0],[4000,3000],[2000,3000],[2000,0]]}]}
        """
        func decode(_ text: String) throws -> FloorFrame {
            try JSONDecoder().decode(FloorFrame.self, from: Data(text.utf8))
        }
        let frame = try decode(fixture)
        let phone = CGSize(width: 280, height: 160)
        let viewports = [phone, CGSize(width: 620, height: 220), CGSize(width: 820, height: 840)]
        for size in viewports {
            let bounds = CGRect(origin: .zero, size: size)
            for angle in stride(from: -360.0, through: 360, by: 5) {
                guard let camera = Home3DCamera(frame: frame, size: size, angle: angle, zoom: 1) else {
                    preconditionFailure("Missing projection")
                }
                precondition(camera.walls.count == 3)
                precondition(camera.walls.map(\.depth) == camera.walls.map(\.depth).sorted(by: >))
                for wall in camera.walls {
                    precondition(frame.walls.contains { line in
                        zip(line, line.dropFirst()).contains { pair in
                            pair.0 == wall.start && pair.1 == wall.end
                        }
                    })
                    for p in [wall.start, wall.end] {
                        let base = camera.project(p[0], p[1])
                        let cap = camera.project(p[0], p[1], height: Home3DCamera.rise)
                        precondition(bounds.contains(base) && bounds.contains(cap))
                        precondition(base.x == cap.x && cap.y < base.y)
                    }
                }
                for room in frame.rooms {
                    for p in room.points {
                        precondition(bounds.contains(camera.project(p[0], p[1])))
                    }
                }
            }
        }
        let fit = Home3DCamera(frame: frame, size: phone, angle: 0, zoom: 1)!
        precondition(fit.project(0, 0).x < fit.project(1000, 0).x)
        precondition(fit.project(0, 0).y > fit.project(0, 1000).y)
        let focused = Home3DCamera(frame: frame, size: phone, angle: 0, zoom: 10, focus: frame.rooms[0])!
        precondition(focused.scale == 4 * fit.scale)
        precondition(focused.project(1000, 1500) == CGPoint(x: phone.width / 2, y: phone.height / 2))
        let empty = try decode(#"{"floorVersion":1,"state":"Idle","rooms":[],"walls":[[[1,2]]]}"#)
        let editing = try decode(fixture.replacingOccurrences(of: "ready", with: "editing"))
        let missing = try decode(fixture.replacingOccurrences(of: #""floorVersion":7,"#, with: ""))
        let malformed = try decode(fixture.replacingOccurrences(of: "[1600,0]", with: "[1600]"))
        for invalid in [empty, editing, missing, malformed] {
            precondition(Home3DCamera(frame: invalid, size: phone, angle: 0, zoom: 1) == nil)
        }
        precondition(Home3DCamera(frame: frame, size: .zero, angle: 0, zoom: 1) == nil)
        precondition(Home3DCamera(frame: frame, size: phone, angle: .nan, zoom: 1) == nil)
        let now = frame.received
        precondition(Home3DCamera.marker(frame, at: now) == .recent)
        precondition(Home3DCamera.marker(frame, at: now.addingTimeInterval(-1)) == .hidden)
        precondition(Home3DCamera.marker(frame, at: now.addingTimeInterval(14)) == .lastKnown)
        precondition(Home3DCamera.marker(frame, at: now.addingTimeInterval(119)) == .hidden)
        precondition(Home3DCamera.marker(frame.displayed(disconnected: true), at: now) == .hidden)
        precondition(Home3DCamera.marker(editing, at: editing.received) == .hidden)
        let old = try decode(fixture.replacingOccurrences(of: "Ms\":300", with: "Ms\":75000"))
        precondition(Home3DCamera.marker(old, at: old.received) == .lastKnown)
        print("Checked 435 camera fits, reported wall gaps, focus and stale Cube positions.")
    }
}
