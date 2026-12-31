import Foundation
#if os(iOS)
import ActivityKit

struct CubeAttributes: ActivityAttributes {
    typealias ContentState = CubeSnapshot
}
#endif

/// The extension receives this projection only. No account, room label, floor,
/// arbitrary frame text or control capability is part of the shared schema.
struct CubeSnapshot: Codable, Hashable {
    let battery: Int?
    let status: String
    let at: Date
    var expires: Date
    let lastRun: Date?
    let lastMinutes: Int?
    let partial: Bool

    func isStale(at date: Date) -> Bool {
        date < at || date >= expires || date.timeIntervalSince(at) >= 75
    }

    #if os(iOS)
    static var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.me.harshitpatel.sweep.preview")?
            .appendingPathComponent("cube-widget.json")
    }

    static func read() -> Self? {
        guard let file, let data = try? Data(contentsOf: file), data.count < 1024 else { return nil }
        return try? JSONDecoder().decode(Self.self, from: data)
    }
    #endif
}
