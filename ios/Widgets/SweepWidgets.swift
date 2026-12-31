import ActivityKit
import Foundation
import SwiftUI
import WidgetKit

@main
struct SweepWidgets: WidgetBundle {
    var body: some Widget {
        CubeWidget()
        CubeActivity()
    }
}

private struct CubeEntry: TimelineEntry {
    let date: Date
    let snapshot: CubeSnapshot?
}

private struct CubeProvider: TimelineProvider {
    func placeholder(in context: Context) -> CubeEntry {
        let now = Date()
        let sample = CubeSnapshot(battery: 82, status: "Cleaning", at: now,
                                  expires: now.addingTimeInterval(15),
                                  lastRun: now.addingTimeInterval(-3600), lastMinutes: 28, partial: false)
        return CubeEntry(date: now, snapshot: sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (CubeEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : CubeEntry(date: Date(), snapshot: CubeSnapshot.read()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CubeEntry>) -> Void) {
        let now = Date()
        let snapshot = CubeSnapshot.read()
        var entries = [CubeEntry(date: now, snapshot: snapshot)]
        if let snapshot, snapshot.expires > now {
            entries.append(CubeEntry(date: snapshot.expires, snapshot: snapshot))
        }
        // The app reloads the timeline on new reports and sign-out. No background polling.
        completion(Timeline(entries: entries, policy: .never))
    }
}

// WidgetKit can render a timeline early or deliver it late. Always print the time
// of the reading, even when the system has not yet switched to the expired view.
private struct Report {
    let snapshot: CubeSnapshot
    let stale: Bool

    init(_ snapshot: CubeSnapshot, date: Date = Date(), expired: Bool = false) {
        self.snapshot = snapshot
        stale = expired || snapshot.isStale(at: max(date, Date()))
    }

    var battery: String { snapshot.battery.map { "\($0)%" } ?? "—" }
    var chargeLabel: String { snapshot.battery.map { "Battery \($0) percent" } ?? "Battery unavailable" }
    var symbol: String {
        if stale { return "clock.arrow.circlepath" }
        switch snapshot.status {
        case "Charging": return "bolt.fill"
        case "Paused": return "pause.fill"
        case "Fault": return "exclamationmark.triangle.fill"
        case "Cleaning": return "sparkles"
        default: return "house.fill"
        }
    }
    var stamp: String { snapshot.at.formatted(.dateTime.month(.abbreviated).day().hour().minute()) }
    var clock: String {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "HH:mm"
        return format.string(from: snapshot.at)
    }
    var spoken: String {
        "Cube. \(stale ? "Out of date. " : "")Reported \(stamp). \(snapshot.status). \(chargeLabel)."
    }
}

private struct Charge: View {
    let report: Report
    var body: some View {
        HStack(spacing: 4) {
            if let percent = report.snapshot.battery {
                let level = (percent + 12) / 25 * 25
                Image(systemName: "battery.\(level)")
            }
            Text(report.battery).monospacedDigit()
        }
        .font(.subheadline.weight(.semibold))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(report.chargeLabel)
    }
}

private struct LastRun: View {
    let snapshot: CubeSnapshot
    var body: some View {
        if let run = snapshot.lastRun {
            VStack(alignment: .leading, spacing: 3) {
                Text(snapshot.partial ? "Partial run" : "Last run")
                    .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                if let minutes = snapshot.lastMinutes {
                    Text("\(minutes) min").font(.headline).monospacedDigit()
                }
                Text(run.formatted(.dateTime.month(.abbreviated).day().hour().minute()))
                    .font(.caption)
            }
            .accessibilityElement(children: .combine)
        }
    }
}

private struct ReportCard: View {
    let report: Report
    let wide: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 5) {
                Image(systemName: report.symbol)
                    .foregroundStyle(report.stale ? Color.secondary : Color.blue)
                    .widgetAccentable()
                Text("Sweep").font(.subheadline.bold())
                Spacer(minLength: 2)
                Charge(report: report)
            }
            .accessibilityHidden(true)
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(report.stale ? "Out of date" : "Last report")
                        .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                    Text(report.snapshot.status).font(.title3.bold())
                    Text(report.stamp).font(.caption).monospacedDigit()
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(report.spoken)
                .frame(maxWidth: .infinity, alignment: .leading)
                if wide, report.snapshot.lastRun != nil {
                    Divider().frame(height: 46)
                    LastRun(snapshot: report.snapshot)
                }
            }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
    }
}

private struct WidgetFace: View {
    @Environment(\.widgetFamily) private var family
    let entry: CubeEntry

    var body: some View {
        Group {
            if let snapshot = entry.snapshot {
                let report = Report(snapshot, date: entry.date)
                switch family {
                case .accessoryInline:
                    Text("Cube \(report.clock) · \(report.stale ? "Out of date" : snapshot.status)")
                        .accessibilityLabel(report.spoken)
                case .accessoryCircular:
                    ZStack {
                        AccessoryWidgetBackground()
                        VStack(spacing: 0) {
                            Text(report.stale ? "Saved" : report.battery).font(.headline)
                            Text(report.clock).font(.caption2).monospacedDigit()
                        }
                        .padding(4).lineLimit(1).minimumScaleFactor(0.65)
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(report.spoken)
                case .accessoryRectangular:
                    VStack(alignment: .leading, spacing: 1) {
                        HStack {
                            Text(report.stale ? "Out of date" : "Cube")
                            Spacer(minLength: 4)
                            Text(report.battery)
                        }
                        .font(.caption.weight(.semibold))
                        Text(snapshot.status).font(.headline)
                        Text(report.stamp).font(.caption)
                    }
                    .lineLimit(1).minimumScaleFactor(0.7)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(report.spoken)
                default:
                    ReportCard(report: report, wide: family == .systemMedium)
                }
            } else if family == .accessoryCircular {
                Image(systemName: "sparkles").accessibilityLabel("Open Sweep for a reading")
            } else {
                Text("Open Sweep for a reading").font(.headline)
            }
        }
        .privacySensitive()
        .containerBackground(for: .widget) {
            if family == .systemSmall || family == .systemMedium {
                LinearGradient(colors: [.blue.opacity(0.15), .blue.opacity(0.03)],
                               startPoint: .topLeading, endPoint: .bottomTrailing)
            } else {
                Color.clear
            }
        }
    }
}

private struct CubeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "SweepStatus", provider: CubeProvider()) { entry in
            WidgetFace(entry: entry)
        }
        .configurationDisplayName("Cube report")
        .description("See the last status and battery reading saved by Sweep.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

private struct CubeActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CubeAttributes.self) { context in
            let report = Report(context.state, expired: context.isStale)
            ReportCard(report: report, wide: true)
                .padding().privacySensitive()
        } dynamicIsland: { context in
            let report = Report(context.state, expired: context.isStale)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(report.stale ? "Out of date" : "Sweep", systemImage: report.symbol)
                        .font(.caption.bold()).privacySensitive()
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Charge(report: report).privacySensitive()
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(report.snapshot.status).font(.headline)
                            Text("Reported \(report.stamp)").font(.caption)
                        }
                        Spacer(minLength: 4)
                        LastRun(snapshot: report.snapshot)
                    }
                    .lineLimit(1).minimumScaleFactor(0.7).privacySensitive()
                }
            } compactLeading: {
                Image(systemName: report.symbol).accessibilityLabel("Sweep").privacySensitive()
            } compactTrailing: {
                Text(report.clock).font(.caption2).monospacedDigit()
                    .accessibilityLabel(report.spoken).privacySensitive()
            } minimal: {
                Text(report.clock).font(.caption2).monospacedDigit()
                    .lineLimit(1).minimumScaleFactor(0.6)
                    .accessibilityLabel(report.spoken).privacySensitive()
            }
        }
    }
}
