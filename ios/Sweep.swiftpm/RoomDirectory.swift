import SwiftUI

struct RoomDirectory: View {
    let frame: FloorFrame
    let finish: Finish
    let selected: FloorFrame.Room?
    let date: Date
    let recentOnly: Bool
    let locate: (FloorFrame.Room) -> Void
    @State private var query = ""
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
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
                RoundedRectangle(cornerRadius: 6)
                    .fill(colour).frame(width: 24, height: 24)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(room.name).font(.headline).foregroundStyle(finish.ink)
                    if let age {
                        Text(age == 0 ? "Seen just now" : "Seen \(age)s ago")
                            .font(.subheadline).monospacedDigit().foregroundStyle(finish.muted)
                    } else if let area = room.area, area > 0 {
                        Text("≈ \(area, format: .number.precision(.fractionLength(1))) m²")
                            .font(.subheadline).foregroundStyle(finish.muted)
                            .accessibilityLabel("About \(area, format: .number.precision(.fractionLength(1))) square metres")
                    }
                }
                Spacer()
                Image(systemName: selected == room ? "checkmark" : "scope")
                    .foregroundStyle(finish.accent).accessibilityHidden(true)
            }.frame(minHeight: 48).contentShape(Rectangle())
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected == room ? .isSelected : [])
        .accessibilityHint("Centres the floor plan on this room and stops following the robot.")
    }

    var body: some View {
        let matches = entries
        let palette = finish.rooms
        NavigationStack {
            List {
                Section {
                    ForEach(matches) { entry in
                        row(entry.room, colour: palette[entry.id % palette.count], age: entry.age)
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
        .tint(finish.accent)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}
