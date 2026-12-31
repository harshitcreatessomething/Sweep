import SwiftUI

struct RoomDirectory: View {
    let frame: FloorFrame
    let finish: Finish
    let selected: FloorFrame.Room?
    let locate: (FloorFrame.Room) -> Void
    @State private var query = ""
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    private struct Entry: Identifiable {
        let id: Int
        let room: FloorFrame.Room
    }

    private func row(_ room: FloorFrame.Room, colour: Color) -> some View {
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
                    if let area = room.area, area > 0 {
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
        let matches = frame.directory(query).map { Entry(id: $0, room: frame.rooms[$0]) }
        let palette = finish.rooms
        NavigationStack {
            List(matches) { entry in
                row(entry.room, colour: palette[entry.id % palette.count])
            }
            .overlay {
                if matches.isEmpty { ContentUnavailableView.search(text: query) }
            }
            .navigationTitle("Rooms")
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
