import Foundation

@main
struct ReplayChecks {
    @MainActor
    static func main() async throws {
        func read(_ points: [Int], gaps: [Int] = [], run: Int64 = 9500, at: Int64 = 1000) throws -> RunReplay {
            let row: [String: Any] = ["run": run, "at": at, "points": points, "gaps": gaps]
            return try JSONDecoder().decode(RunReplay.self, from: JSONSerialization.data(withJSONObject: row))
        }

        // The first tracked fix can come before Sweep sees the run start.
        let path = try read([0, 0, 0, 3000, 300, 0, 123000, 900, 900, 126000, 900, 1200], gaps: [2])
        precondition(path.id == 9500 && path.at == 1000 && path.first == 0 && path.end == 126000)
        precondition(path.gaps == 1)
        precondition(path.cursor(at: 2999).index == 0)
        precondition(path.cursor(at: 3000).index == 1 && path.cursor(at: 3000).missing == 0)
        for ms in [3001, 60000, 122999] {
            let here = path.cursor(at: ms)
            precondition(here.index == 1 && here.missing == 120000)
            precondition(path.samples[here.index].x == 300)
        }
        precondition(path.cursor(at: 123000).index == 2 && path.cursor(at: 123000).missing == 0)
        precondition(path.cursor(at: 200000).index == 3)
        var tick = 3001
        for _ in 0..<20 { tick = path.step(from: tick) }
        precondition(tick == 123000 && path.step(from: tick) == 124000)
        precondition(path.step(from: path.end) == path.end)

        let shortBreak = try read([0, 1, 2, 3000, 2, 3], gaps: [1])
        precondition(shortBreak.cursor(at: 1).missing == 3000)
        let sparse = try read([0, 0, 0, 7000, 1500, 0, 14001, 1501, 0, 15001, 0, 0])
        precondition(sparse.gaps == 2)
        precondition(sparse.cursor(at: 5).missing == 0)
        precondition(sparse.cursor(at: 7001).missing == 7001)
        precondition(sparse.cursor(at: 15000).missing == 1000)
        let single = try read([0, -100000, 100000])
        precondition(single.samples.count == 1 && single.cursor(at: 0).index == 0 && single.step(from: 0) == 0)

        // Maximum path, with every pair separated. The first offset need not be zero.
        let maximum = (1...600).flatMap { [$0 * 1_440_000, $0, -$0] }
        let full = try read(maximum, gaps: Array(1..<600))
        precondition(full.samples.count == 600 && full.gaps == 599 && full.end == 864_000_000)
        precondition((try? read(maximum + [864000000, 1, 2])) == nil)
        for bad in [[], [0, 0], [0, 1, 2, 3], [-1, 0, 0], [864000001, 1, 2],
                    [0, -100001, 0], [0, 0, 100001], [1, 1, 1, 1, 2, 2], [1, 1, 1, 0, 2, 2]] {
            precondition((try? read(bad)) == nil)
        }
        for bad in [[0], [-1], [3], [1, 1], [2, 1], [1, 2, 3]] {
            precondition((try? read([0, 0, 0, 10, 1, 2, 15, 1, 3], gaps: bad)) == nil)
        }
        for stamp in [Int64(-1), Int64.max] {
            precondition((try? read([0, 1, 2], run: stamp)) == nil)
            precondition((try? read([0, 1, 2], at: stamp)) == nil)
        }
        for bad in [#"{"run":1,"at":2,"points":[0,0,0]}"#,
                    #"{"run":1,"at":2,"points":[0,0.5,0],"gaps":[]}"#,
                    #"{"run":1,"at":2,"points":[[0,0,0]],"gaps":[]}"#,
                    #"{"run":1,"at":2,"points":[0,0,0],"gaps":"0"}"#] {
            precondition((try? JSONDecoder().decode(RunReplay.self, from: Data(bad.utf8))) == nil)
        }
        let packet: [String: Any] = ["run": 9500, "at": 1000, "points": [0, 0, 0], "gaps": [Int]()]
        var requests = 0
        let opened = await RunReplay.request(9500) { finish in
            requests += 1
            Task { @MainActor in
                await Task.yield()
                finish(packet)
            }
        }
        precondition(requests == 1 && opened?.run == 9500 && opened?.samples.count == 1)
        let foreign = await RunReplay.request(123) { $0(packet) }
        let failed = await RunReplay.request(9500) { $0(nil) }
        let empty = await RunReplay.request(9500) { $0(NSNull()) }
        var oversized = packet
        oversized["extra"] = String(repeating: "x", count: 65_536)
        let tooLarge = await RunReplay.request(9500) { $0(oversized) }
        precondition(foreign == nil && failed == nil && empty == nil && tooLarge == nil)
        print("Checked asynchronous replay callback, run match, missing reply and size cap.")
        print("Checked replay shape, size and time limits, single fixes, explicit breaks, jumps and scrubbing.")
    }
}
