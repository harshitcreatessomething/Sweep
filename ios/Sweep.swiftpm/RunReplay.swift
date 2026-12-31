import Foundation

// One requested replay, never the live trail. The first fix can precede
// the history row, so offsets are relative to at, not to the run identifier.
struct RunReplay: Decodable, Identifiable {
    struct Sample {
        let ms: Int
        let x, y: Int
        let breakBefore: Bool
    }

    let run, at: Int64
    var id: Int64 { run }
    let samples: [Sample]
    var first: Int { samples[0].ms }
    var end: Int { samples[samples.count - 1].ms }
    var gaps: Int { samples.filter { $0.breakBefore }.count }

    enum CodingKeys: String, CodingKey { case run, at, points, gaps }

    init(from decoder: Decoder) throws {
        let data = try decoder.container(keyedBy: CodingKeys.self)
        let invalid = DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath,
                                                         debugDescription: "Invalid replay"))
        run = try data.decode(Int64.self, forKey: .run)
        at = try data.decode(Int64.self, forKey: .at)
        let latest = Int64(Date().timeIntervalSince1970 * 1000) + 300_000
        var triples = try data.nestedUnkeyedContainer(forKey: .points)
        var breaks = try data.nestedUnkeyedContainer(forKey: .gaps)
        guard run >= 0, at >= 0, run <= latest, at <= latest,
              let count = triples.count, (3...1800).contains(count), count % 3 == 0,
              let gapCount = breaks.count, gapCount < count / 3 else { throw invalid }

        var indices = Set<Int>()
        var previous = 0
        while !breaks.isAtEnd {
            let index = try breaks.decode(Int.self)
            guard index > previous, index < count / 3 else { throw invalid }
            indices.insert(index)
            previous = index
        }

        var fixes: [Sample] = []
        while !triples.isAtEnd {
            let ms = try triples.decode(Int.self)
            let x = try triples.decode(Int.self)
            let y = try triples.decode(Int.self)
            guard ms > (fixes.last?.ms ?? -1), ms <= 864_000_000,
                  (-100_000...100_000).contains(x), (-100_000...100_000).contains(y) else {
                throw invalid
            }
            var gap = indices.contains(fixes.count)
            if let last = fixes.last {
                // The browser also avoids connecting sparse, thinned readings.
                let dx = x - last.x, dy = y - last.y
                gap = gap || ms - last.ms > 7000 || dx * dx + dy * dy > 1500 * 1500
            }
            fixes.append(Sample(ms: ms, x: x, y: y, breakBefore: gap))
        }
        samples = fixes
    }

    @MainActor
    static func request(_ run: Int64, invoke: (@escaping (Any?) -> Void) -> Void) async -> RunReplay? {
        await withCheckedContinuation { continuation in
            invoke { value in
                guard let object = value as? [String: Any],
                      JSONSerialization.isValidJSONObject(object),
                      let data = try? JSONSerialization.data(withJSONObject: object), data.count < 65_536,
                      let replay = try? JSONDecoder().decode(RunReplay.self, from: data),
                      replay.run == run else {
                    continuation.resume(returning: nil)
                    return
                }
                continuation.resume(returning: replay)
            }
        }
    }

    // Only ever point to an actual sample. During a break the prior sample
    // remains visible as a hollow marker, with no inferred position or room.
    func cursor(at ms: Int) -> (index: Int, missing: Int) {
        let i = samples.lastIndex { $0.ms <= ms } ?? 0
        guard ms > samples[i].ms, i + 1 < samples.count, samples[i + 1].breakBefore else {
            return (i, 0)
        }
        return (i, samples[i + 1].ms - samples[i].ms)
    }

    // A long interruption takes at most 20 ticks. Land on its first new
    // sample instead of carrying the accelerated speed into a later stretch.
    func step(from ms: Int) -> Int {
        let here = cursor(at: ms)
        if here.missing > 0 {
            return min(samples[here.index + 1].ms, ms + max(1000, (here.missing + 19) / 20))
        }
        return min(end, min(end, max(first, ms)) + 1000)
    }
}

#if os(iOS)
import SwiftUI

struct RunReplayView: View {
    let frame: FloorFrame
    @Environment(\.sweepLanguage) private var language
    let replay: RunReplay
    @Environment(\.dismiss) private var dismiss
    let phase: ScenePhase
    @State private var playing = false
    @State private var position = 0

    private var ms: Int { min(replay.end, max(replay.first, position)) }

    private func duration(_ value: Int) -> String {
        let seconds = value / 1000
        return String(format: "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
    }

    private func chart(index: Int, missing: Bool) -> some View {
        Canvas { context, size in
            // Fit the entire recording even when no outline is available or
            // some positions fall outside the current floor plan.
            let samples = replay.samples
            var left = Double(samples[0].x), right = left
            var bottom = Double(samples[0].y), top = bottom
            func include(_ x: Double, _ y: Double) {
                left = min(left, x)
                right = max(right, x)
                bottom = min(bottom, y)
                top = max(top, y)
            }
            for p in samples { include(Double(p.x), Double(p.y)) }
            for line in frame.walls + frame.rooms.map(\.points) {
                for p in line where p.count == 2 { include(p[0], p[1]) }
            }
            let width = Double(size.width), height = Double(size.height)
            let scale = min(max(0, width - 44) / max(1, right - left),
                            max(0, height - 44) / max(1, top - bottom))
            func point(_ x: Double, _ y: Double) -> CGPoint {
                CGPoint(x: width / 2 + (x - (left + right) / 2) * scale,
                        y: height / 2 - (y - (top + bottom) / 2) * scale)
            }
            func outline(_ vertices: [[Double]]) -> Path {
                var path = Path()
                guard vertices.allSatisfy({ $0.count == 2 }) else { return path }
                path.addLines(vertices.map { point($0[0], $0[1]) })
                return path
            }
            for room in frame.rooms {
                let path = outline(room.points)
                context.fill(path, with: .color(.blue.opacity(0.1)))
                context.stroke(path, with: .color(.secondary.opacity(0.45)), lineWidth: 1)
            }
            for wall in frame.walls {
                context.stroke(outline(wall), with: .color(.primary), lineWidth: 2)
            }
            func dot(_ sample: RunReplay.Sample, _ radius: CGFloat) -> Path {
                let p = point(Double(sample.x), Double(sample.y))
                return Path(ellipseIn: CGRect(x: p.x - radius, y: p.y - radius,
                                              width: radius * 2, height: radius * 2))
            }
            // Dots alone: a straight line between readings could cross a wall.
            for sample in samples[...index] {
                context.fill(dot(sample, 2.5), with: .color(.blue))
            }
            let marker = dot(samples[index], 10)
            context.fill(marker, with: .color(Color(uiColor: .systemBackground)))
            context.stroke(marker, with: .color(.primary), lineWidth: 2.5)
            if !missing { context.fill(dot(samples[index], 6), with: .color(.blue)) }
        }
        .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 20))
        .accessibilityHidden(true)
    }

    private func status(index: Int, missing: Int) -> String {
        if missing > 0 {
            let span = missing < 1000 ? language("less than a second") : duration(missing)
            return language("Gap of {0} in saved positions. Showing the last recorded position.", span)
        }
        let sample = replay.samples[index]
        let fix = CGPoint(x: Double(sample.x), y: Double(sample.y))
        let room = frame.room(containing: fix)?.name
        let number = language("Position {0} of {1}", (index + 1).formatted(.number.locale(language.locale)))
            .replacingOccurrences(of: "{1}", with: replay.samples.count.formatted(.number.locale(language.locale)))
        return room.map { number + " · " + language("{0} on the current map", $0) } ?? number
    }

    private func controls(index: Int, description: String) -> some View {
        let time = language("{0} of {1}", duration(ms - replay.first))
            .replacingOccurrences(of: "{1}", with: duration(replay.end - replay.first))
        return VStack(spacing: 8) {
            Slider(value: Binding(get: { Double(ms) }, set: { playing = false; position = Int($0) }),
                   in: Double(replay.first)...Double(replay.end))
                .frame(minHeight: 44)
                .accessibilityLabel(language("Time in this recording"))
                .accessibilityValue(time + ". " + description)
                .accessibilityAdjustableAction { direction in
                    playing = false
                    switch direction {
                    case .increment: position = replay.samples[min(index + 1, replay.samples.count - 1)].ms
                    case .decrement:
                        let previous = ms > replay.samples[index].ms ? index : max(0, index - 1)
                        position = replay.samples[previous].ms
                    @unknown default: break
                    }
                }
            Text(time).font(.subheadline).monospacedDigit()
            Button {
                if ms == replay.end { position = replay.first }
                playing.toggle()
            } label: {
                Label(language(playing ? "Pause replay" : "Play replay"), systemImage: playing ? "pause.fill" : "play.fill")
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
        }
    }

    var body: some View {
        let cursor = replay.cursor(at: ms)
        let detail = status(index: cursor.index, missing: cursor.missing)
        let date = Date(timeIntervalSince1970: Double(replay.at + Int64(ms)) / 1000)
        NavigationStack {
            GeometryReader { viewport in
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        Text(date.formatted(.dateTime.year().month().day().hour().minute().second().locale(language.locale)))
                            .font(.headline).monospacedDigit()
                        chart(index: cursor.index, missing: cursor.missing > 0)
                            .frame(height: min(420, max(180, viewport.size.height * 0.40)))
                        if replay.samples.count > 1 {
                            controls(index: cursor.index, description: detail)
                            Text(detail).font(.body.weight(.medium))
                            if replay.gaps > 0 {
                                Text(replay.gaps == 1 ? language("1 gap in this recording.") : language("{0} gaps in this recording.", replay.gaps.formatted(.number.locale(language.locale))))
                                Text(language("10× playback. Long gaps pass in about two seconds."))
                            } else {
                                Text(language("10× playback"))
                            }
                        } else {
                            Text(language("Only one position was recorded."))
                            Text(detail).font(.body.weight(.medium))
                        }
                        Text(language("Dots show reported positions on the current map. They can’t confirm which areas were cleaned."))
                            .foregroundStyle(.secondary)
                    }
                    .font(.subheadline)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: 660, alignment: .leading)
                    .padding()
                    .frame(maxWidth: .infinity)
                }
            }
            .navigationTitle(language("Cleaning replay"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(language("Done")) { playing = false; dismiss() }
                }
            }
        }
        .accessibilityHidden(phase != .active)
        .overlay { if phase != .active { Color.black.ignoresSafeArea() } }
        .onChange(of: phase) { _, next in if next != .active { playing = false } }
        .onDisappear { playing = false }
        .task(id: playing) {
            while playing && !Task.isCancelled {
                do { try await Task.sleep(for: .milliseconds(100)) } catch { return }
                guard playing, phase == .active, !Task.isCancelled else { return }
                position = replay.step(from: ms)
                if position == replay.end { playing = false }
            }
        }
    }
}
#endif
