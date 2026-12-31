import Foundation

// Keep external links separate from the web view that holds the account session.
// Only open canonical public pages. Never forward queries, fragments or user info.
enum SweepLinks {
    static let host = "sweep.harshitpatel.me"
    static let privacy = URL(string: "https://" + host + "/privacy")!
    static let about = URL(string: "https://" + host + "/about")!
    static let support = URL(string: "https://" + host + "/support")!

    static func publicPage(_ url: URL?) -> URL? {
        [privacy, support, about].first { $0.absoluteString == url?.absoluteString }
    }
}
