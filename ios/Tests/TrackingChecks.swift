import Foundation
import CoreGraphics

@main
struct TrackingChecks {
    static func main() throws {
        for page in [SweepLinks.privacy, SweepLinks.support, SweepLinks.about] {
            precondition(SweepLinks.publicPage(page) == page)
            precondition(SweepLinks.publicPage(URL(string: page.absoluteString + "?x=1")) == nil)
            precondition(SweepLinks.publicPage(URL(string: page.absoluteString + "#help")) == nil)
        }
        for other in ["http://sweep.harshitpatel.me/support", "https://example.invalid/privacy",
                      "https://sweep.harshitpatel.me/floor", "https://user@sweep.harshitpatel.me/privacy"] {
            precondition(SweepLinks.publicPage(URL(string: other)) == nil)
        }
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
        precondition(old.stateLabel == nil)
        let custom = try read(#"{"state":"Charging · Cleaning","stateLabel":"Charging","walls":[],"rooms":[]}"#)
        let empty = #"{"state":"Idle","walls":[],"rooms":[]}"#
        let legacy = try read(empty)
        precondition(legacy.mapNotice?.title == "Waiting for a map")
        precondition(legacy.history == nil)
        try checkCleaningHistory()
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
        precondition(stale.currentFix(at: stale.received) == nil)
        precondition(stale.room(at: stale.received) == nil && stale.age(stale.received) == 1)
        let edgeStatus = try read(#"{"statusAgeMs":74000,"# + String(sample.dropFirst()))
        precondition(edgeStatus.room(at: edgeStatus.received)?.name == "Study")
        precondition(edgeStatus.currentFix(at: edgeStatus.received.addingTimeInterval(1)) == nil)
        precondition(edgeStatus.room(at: edgeStatus.received.addingTimeInterval(1)) == nil)
        precondition(edgeStatus.currentFix(at: edgeStatus.received.addingTimeInterval(-1)) == nil)
        precondition(edgeStatus.displayed(disconnected: true).currentFix(at: edgeStatus.received) == nil)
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
        precondition(old.mapSummary(in: .en) == "1 room · No wall data")
        precondition(old.mapSummary(in: .fr).hasPrefix("1 pièce"))
        precondition(SweepLanguage.allCases.map(\.rawValue) == ["en", "fr", "es", "de", "hi", "gu"])
        precondition(SweepLanguage(rawValue: "fr-CA") == nil)
        precondition(SweepLanguage(rawValue: "es); window.close()") == nil)
        precondition(SweepLanguage.preferred(["fr-CA"]) == .fr)
        precondition(SweepLanguage.preferred(["it", "hi-IN"]) == .hi)
        precondition(SweepLanguage.preferred(["ja"]) == .en)
        for lang in SweepLanguage.allCases {
            precondition(lang.singular(0) == [SweepLanguage.fr, .hi, .gu].contains(lang))
            precondition(lang.singular(1) && !lang.singular(2))
            precondition(lang("Selected room, {0}", "My {0} room").contains("My {0} room"))
            precondition(lang("Unrecognized text") == "Unrecognized text")
            precondition(lang.status("Cleaning · Idle") == lang("Cleaning") + " · Idle")
            precondition(lang.status(custom.state, label: custom.stateLabel) == lang("Charging") + " · Cleaning")
            precondition(lang.status(custom.state, label: "Charging · Cleaning") ==
                         lang("Charging") + " · " + lang("Cleaning"))
            precondition(lang.status("Charging · Washing mop · Study") ==
                         lang("Charging") + " · " + lang("Washing mop") + " · Study")
            if lang != .en {
                for key in ["Welcome to Sweep", "Offline", "Cleaning history", "Rooms", "Try again", "Close room details"] {
                    precondition(lang(key) != key, "Missing translation for \(key) in \(lang.rawValue)")
                }
            }
        }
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

    static func checkCleaningHistory() throws {
        func frame(_ rows: String) throws -> FloorFrame {
            let json = """
            {"state":"Idle","walls":[],"rooms":[],"history":\(rows)}
            """
            return try JSONDecoder().decode(FloorFrame.self, from: Data(json.utf8))
        }
        let first = #"{"at":1700000000000,"seconds":120,"area":4.5,"rooms":["3","12"],"partial":false,"observed":false}"#
        let next = #"{"at":1700000040000,"spot":true,"seconds":null,"area":null,"rooms":[],"partial":true,"observed":false}"#
        let timed = #"{"at":1700000080000,"seconds":30,"area":0,"rooms":["0"],"partial":true,"observed":true}"#
        func catalog(_ raw: String) throws -> FloorFrame {
            let payload = """
            {"state":"Idle","walls":[],"rooms":[],"floorVersion":2,"history":[\(first)],"replays":\(raw)}
            """
            return try JSONDecoder().decode(FloorFrame.self, from: Data(payload.utf8))
        }
        let listed = try catalog("[1700000000000,1700000040000]")
        precondition(listed.replayIDs == [1_700_000_000_000])
        precondition(listed.displayed(disconnected: true).replayIDs.isEmpty)
        for raw in ["null","{}", "[true]", "[-1]", "[1700000000000,1700000000000]", "[1700000000000,2,3,4,5,6,7]"] {
            let bad = try catalog(raw)
            precondition(bad.replayIDs.isEmpty && bad.isValid && bad.history?.runs?.count == 1)
        }
        let data = try frame("[\(first),\(next),\(timed)]")
        guard let runs = data.history?.runs, runs.count == 3 else { preconditionFailure() }
        precondition(data.isValid && data.mapNotice != nil)
        precondition(runs[1].spot == true && runs[2].spot == nil)
        precondition(runs[0].date.timeIntervalSince1970 == 1700000080)
        precondition(runs[0].observed && runs[0].minutes == 0.5 && runs[0].area == 0)
        precondition(runs[1].partial && runs[1].area == nil && runs[1].minutes == nil && runs[1].rooms.isEmpty)
        precondition(!runs[2].observed && runs[2].minutes == 2 && runs[2].area == 4.5)
        precondition(runs[2].rooms == ["3","12"])
        let empty = try frame("[]")
        precondition(empty.history?.runs?.isEmpty == true)
        let tooManyRooms = (1...81).map { "\"\($0)\"" }.joined(separator: ",")
        var invalidRows: [String] = ["null", "{}", "[{}]"]
        func appendRow(_ row: String) { invalidRows.append("[\(row)]") }
        appendRow(Array(repeating: first, count: 31).joined(separator: ","))
        appendRow(first.replacingOccurrences(of: "120", with: "-1"))
        appendRow(first.replacingOccurrences(of: "4.5", with: "-1"))
        appendRow(timed.replacingOccurrences(of: #""seconds":30"#, with: #""seconds":null"#))
        appendRow(timed.replacingOccurrences(of: "1700000080000", with: "-1"))
        appendRow(first.replacingOccurrences(of: #""12""#, with: #""bad""#))
        appendRow(first.replacingOccurrences(of: #""3","12""#, with: tooManyRooms))
        for invalid in invalidRows {
            let validFrame = try frame(invalid)
            precondition(validFrame.isValid && validFrame.history?.runs == nil)
        }
    }
}
