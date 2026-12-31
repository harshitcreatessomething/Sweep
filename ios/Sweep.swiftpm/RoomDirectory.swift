import SwiftUI

struct RoomDirectory: View {
    let frame: FloorFrame
    let palette: Finish.Palette
    let selected: FloorFrame.Room?
    let date: Date
    let recentOnly: Bool
    let locate: (FloorFrame.Room) -> Void
    @State private var query = ""
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @Environment(\.dynamicTypeSize) private var typeSize
    private struct Entry: Identifiable {
        let id: Int
        let room: FloorFrame.Room
        let age: Int?
    }

    private var entries: [Entry] {
        let matches = frame.directory(query)
        if recentOnly {
            let visible = Set(matches)
            return frame.recentRooms(at: date).compactMap { sighting in
                guard visible.contains(sighting.index) else { return nil }
                return Entry(id: sighting.index, room: frame.rooms[sighting.index], age: sighting.secondsAgo)
            }
        }
        return matches.map { Entry(id: $0, room: frame.rooms[$0], age: nil) }
    }

    private func row(_ room: FloorFrame.Room, colour: Color, age: Int?) -> some View {
        Button {
            locate(room)
            dismiss()
        } label: {
            HStack(spacing: 14) {
                if !typeSize.isAccessibilitySize {
                    RoundedRectangle(cornerRadius: 6)
                        .fill(colour).frame(width: 24, height: 24)
                        .accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text(room.name).font(.headline).foregroundStyle(palette.ink)
                    if let age {
                        Text(age == 0 ? "Seen just now" : age == 1 ? "Seen 1 second ago" : "Seen \(age) seconds ago")
                            .font(.subheadline).monospacedDigit().foregroundStyle(palette.muted)
                    } else if let area = room.area, area > 0 {
                        Text("≈ \(area, format: .number.precision(.fractionLength(1))) m²")
                            .font(.subheadline).foregroundStyle(palette.muted)
                            .accessibilityLabel("About \(area, format: .number.precision(.fractionLength(1))) square metres")
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                if !typeSize.isAccessibilitySize || selected == room {
                    Image(systemName: selected == room ? "checkmark" : "scope")
                        .foregroundStyle(palette.accent).accessibilityHidden(true)
                }
            }.frame(minHeight: 48).contentShape(Rectangle())
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected == room ? .isSelected : [])
        .accessibilityHint("Centres the floor plan on this room and stops following the robot.")
    }

    var body: some View {
        let matches = entries
        let colours = palette.rooms
        NavigationStack {
            List {
                Section {
                    ForEach(matches) { entry in
                        row(entry.room, colour: colours[entry.id % colours.count], age: entry.age)
                    }
                } footer: {
                    if recentOnly && !matches.isEmpty {
                        Text("Latest position in each room over the past five minutes. A position alone can’t tell you how much was cleaned.")
                    }
                }
            }
            .overlay {
                if matches.isEmpty {
                    if recentOnly && query.isEmpty {
                        ContentUnavailableView("No recent rooms", systemImage: "clock",
                            description: Text("Waiting for a position inside a room outline."))
                    } else {
                        ContentUnavailableView.search(text: query)
                    }
                }
            }
            .navigationTitle(recentOnly ? "Recent rooms" : "Rooms")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always),
                        prompt: "Find a room")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
        .overlay { if phase != .active { Color.black.ignoresSafeArea() } }
        .tint(palette.accent)
        .presentationDetents(typeSize.isAccessibilitySize ? [.large] : [.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

typealias ReplayLoader = @MainActor (Int64, Int, UUID) async -> RunReplay?

struct CleaningHistoryView: View {
    let runs: [CleaningHistory.Run]?
    var frame: FloorFrame? = nil
    var loadReplay: ReplayLoader? = nil
    @State private var pending: Int64?
    @State private var replay: RunReplay?
    @State private var failed: Int64?

    private var available: [Int64] { frame?.replayIDs ?? [] }
    private func clearReplay() {
        pending = nil
        failed = nil
        replay = nil
    }

    private func recording(_ run: CleaningHistory.Run) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            row(run)
            if available.contains(run.at), loadReplay != nil {
                Button {
                    failed = nil
                    pending = run.at
                } label: {
                    Label(pending == run.at ? "Opening replay…" : "Replay", systemImage: "play.circle")
                        .frame(minHeight: 44)
                }
                .accessibilityLabel("Replay cleaning from " + run.date.formatted(date: .abbreviated, time: .shortened))
                .accessibilityHint("Shows recorded positions. Does not start a cleaning.")
                .buttonStyle(.borderless)
                .disabled(pending != nil)
                if failed == run.at {
                    Text("Replay unavailable. Check the connection and try again.")
                        .font(.subheadline).accessibilityAddTraits(.updatesFrequently)
                }
            }
        }
    }

    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase

    private func row(_ run: CleaningHistory.Run) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(run.date.formatted(date: .abbreviated, time: .shortened)).font(.headline)
            if run.partial { Label("Partial record", systemImage: "clock.badge.questionmark") }
            if let minutes = run.minutes {
                let value = minutes > 0 && minutes < 1 ? "Under 1" :
                    minutes.formatted(.number.precision(.fractionLength(0...1)))
                Text(value + (run.observed ? " min observed" : " min reported"))
            } else {
                Text("Duration unknown")
            }
            if let area = run.area {
                Text("\(area, format: .number.precision(.fractionLength(0...2))) m² reported")
            } else {
                Text("Area unknown")
            }
            Text(run.rooms.isEmpty ? (run.spot == true ? "One spot" : "Rooms unknown") :
                "Robot rooms " + run.rooms.map { "#" + $0 }.joined(separator: ", "))
                .foregroundStyle(.secondary)
        }
        .font(.subheadline).monospacedDigit().padding(.vertical, 5)
        .accessibilityElement(children: .combine)
    }

    var body: some View {
        NavigationStack {
            List {
                Text("Sweep keeps up to 30 runs by the time it first saw them. Runs while Sweep was asleep are missing. Observed minutes cover only the time Sweep saw the Cube cleaning.")
                    .font(.subheadline).foregroundStyle(.secondary)
                if let runs {
                    if runs.isEmpty { Text("No runs recorded yet.") }
                    ForEach(runs.indices, id: \.self) { index in recording(runs[index]) }
                } else {
                    Text("Cleaning history is unavailable for this floor.")
                }
            }
            .navigationTitle("Cleaning history")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .task(id: pending) {
            guard let run = pending, let frame, let version = frame.floorVersion,
                  let loadReplay, available.contains(run), phase == .active else { return }
            let result = await loadReplay(run, version, frame.sessionEpoch)
            guard !Task.isCancelled, phase == .active, pending == run else { return }
            if let result, result.run == run { replay = result }
            else { failed = run }
            pending = nil
        }
        .onChange(of: phase) { _, next in if next != .active { clearReplay() } }
        .onChange(of: available) { _, ids in
            if let run = pending ?? replay?.run ?? failed, !ids.contains(run) { clearReplay() }
        }
        .sheet(item: $replay) { path in
            if let frame, available.contains(path.run) {
                RunReplayView(frame: frame, replay: path, phase: phase)
            }
        }
        .accessibilityHidden(phase != .active)
        .overlay { if phase != .active { Color.black.ignoresSafeArea() } }
    }
}
