import Foundation

extension CubeSnapshot {
    static func sample(_ frame: FloorFrame) -> Self? {
        guard let ms = frame.statusAgeMs, ms.isFinite, (0...86_400_000).contains(ms) else { return nil }
        let at = frame.received.addingTimeInterval(-ms / 1000)
        let expires = min(at.addingTimeInterval(75), frame.received.addingTimeInterval(15))
        let labels = ["cleaning":"Cleaning", "charging":"Charging", "idle":"Idle",
                      "paused":"Paused", "returning":"Returning", "fault":"Fault", "washing":"Washing"]
        let status = labels[frame.activity ?? ""] ?? "Unknown"
        // A spot is one rectangle. It must not read as the last cleaning of the home.
        let last = frame.history?.runs?.first { $0.spot != true && $0.date <= frame.received }
        let minutes = last?.minutes.flatMap { (1...1440).contains($0) ? Int($0.rounded()) : nil }
        return Self(battery: frame.battery.flatMap { (0...100).contains($0) ? $0 : nil },
                    status: status, at: at, expires: expires, lastRun: last?.date,
                    lastMinutes: minutes, partial: last?.partial == true)
    }
}

#if SWEEP_WIDGETS
import ActivityKit
import WidgetKit
import UIKit

/// Single writer. Frame delivery never waits on ActivityKit. Clear shared
/// storage synchronously on sign-out, even when an update is in flight.
@MainActor
final class LiveUpdates {
    static let shared = LiveUpdates()
    private var last: CubeSnapshot?
    private var lastReload = Date.distantPast
    private var serial: Task<Void, Never>?
    private var running = false
    private var cleared = false

    func receive(_ frame: FloorFrame?) {
        guard UserDefaults.standard.bool(forKey: "sweep.widgets"), let frame,
              let sample = CubeSnapshot.sample(frame) else { clear(); return }
        publish(sample)
    }

    /// An explicit sign-out or deletion also ends the opt-in. A server that
    /// slept or a lost session only calls clear().
    func signedOut() {
        UserDefaults.standard.set(false, forKey: "sweep.widgets")
        clear()
    }

    func disconnected() {
        guard var sample = last else { return }
        sample.expires = min(sample.expires, Date())
        publish(sample)
    }

    private func publish(_ sample: CubeSnapshot) {
        let now = Date()
        cleared = false
        let previous = last
        last = sample
        let changed = previous?.status != sample.status || previous?.battery != sample.battery ||
            previous?.lastRun != sample.lastRun || previous?.isStale(at: now) != sample.isStale(at: now)
        if let url = CubeSnapshot.file {
            do {
                try JSONEncoder().encode(sample).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                var path = url
                try path.setResourceValues(values)
            } catch {
                try? FileManager.default.removeItem(at: url)
            }
        }
        if changed || now.timeIntervalSince(lastReload) >= 300 {
            lastReload = now
            WidgetCenter.shared.reloadTimelines(ofKind: "SweepStatus")
        }
        let stale = sample.isStale(at: now)
        if !stale && ["Idle","Charging","Returning","Washing"].contains(sample.status) {
            if running || !Activity<CubeAttributes>.activities.isEmpty { end() }
            return
        }
        // Starting a new activity is opt-in, foreground-only and tied to an
        // observed transition. Do not reopen one dismissed during this run.
        let start = !running && !stale && sample.status == "Cleaning" &&
            UIApplication.shared.applicationState == .active
        if start { running = true }
        let prior = serial
        serial = Task {
            await prior?.value
            let content = ActivityContent(state: sample, staleDate: sample.expires)
            if let activity = Activity<CubeAttributes>.activities.first {
                await activity.update(content)
            } else if start, !sample.isStale(at: Date()), self.last == sample,
                      ActivityAuthorizationInfo().areActivitiesEnabled {
                _ = try? Activity.request(attributes: CubeAttributes(), content: content, pushType: nil)
            }
        }
    }

    func clear() {
        guard !cleared else { return }
        cleared = true
        last = nil
        if let url = CubeSnapshot.file { try? FileManager.default.removeItem(at: url) }
        WidgetCenter.shared.reloadTimelines(ofKind: "SweepStatus")
        end()
    }

    private func end() {
        running = false
        let prior = serial
        serial = Task {
            await prior?.value
            for activity in Activity<CubeAttributes>.activities {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }
}
#endif
