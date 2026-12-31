import Foundation

@main
struct SnapshotChecks {
    static func main() throws {
        let json = """
        {"activity":"cleaning","state":"Cleaning · Private Room","battery":63,"statusAgeMs":65000,
          "walls":[],"rooms":[],"history":[{"at":1700000000000,"seconds":780,"area":23,
          "partial":true,"observed":false,"rooms":["123"]}]}
        """
        let now = Date(timeIntervalSince1970: 1700012345)
        func sample(_ text: String) throws -> CubeSnapshot? {
            var frame = try JSONDecoder().decode(FloorFrame.self, from: Data(text.utf8))
            frame.received = now
            return CubeSnapshot.sample(frame)
        }
        let s = try sample(json)!
        precondition(s.status == "Cleaning" && s.battery == 63)
        precondition(s.lastMinutes == 13 && s.partial)
        precondition(s.lastRun == Date(timeIntervalSince1970: 1700000000))
        precondition(s.at == now.addingTimeInterval(-65))
        precondition(!s.isStale(at: now.addingTimeInterval(9)))
        precondition(s.isStale(at: now.addingTimeInterval(10)))
        precondition(s.isStale(at: now.addingTimeInterval(-66)))
        // A newer spot never replaces the last cleaning, and alone it is not one.
        let spot = #"{"at":1700003600000,"seconds":60,"area":1,"partial":false,"observed":false,"rooms":[],"spot":true}"#
        let mixed = try sample(json.replacingOccurrences(of: #""history":["#, with: #""history":["# + spot + ","))!
        precondition(mixed.lastRun == s.lastRun && mixed.lastMinutes == 13)
        let only = try sample(#"{"activity":"idle","state":"Idle","battery":63,"statusAgeMs":0,"walls":[],"rooms":[],"history":["# + spot + "]}")!
        precondition(only.lastRun == nil && only.lastMinutes == nil)
        let fast = try sample(json.replacingOccurrences(of: "65000", with: "0"))!
        precondition(fast.isStale(at: now.addingTimeInterval(15)))
        let missing = try sample(json.replacingOccurrences(of: "65000", with: "null"))
        precondition(missing == nil)
        let bad = try sample(json.replacingOccurrences(of: "cleaning", with: "Secret").replacingOccurrences(of: "63", with: "107"))!
        precondition(bad.status == "Unknown" && bad.battery == nil)
        let record = String(decoding: try JSONEncoder().encode(s), as: UTF8.self)
        for word in ["Private", "rooms", "123\"", "history", "walls", "state", "location", "ticket"] {
            precondition(!record.contains(word))
        }
        print("Shared snapshot redaction, stale data and last run checks passed")
    }
}
