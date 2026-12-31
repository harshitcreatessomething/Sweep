import Foundation
#if os(iOS)
import AppIntents
#endif

// A room name is a WebKit argument, never source code or a robot command.
enum CubeRequest: Equatable {
    case status, due, plan(String), stop

    var arguments: [String: Any] {
        switch self {
        case .status: return ["action": "status", "room": NSNull()]
        case .due: return ["action": "due", "room": NSNull()]
        case .plan(let room): return ["action": "plan", "room": room]
        case .stop: return ["action": "stop", "room": NSNull()]
        }
    }

    var showControls: Bool {
        switch self {
        case .plan, .stop: return true
        case .status, .due: return false
        }
    }

    var unavailable: String {
        let language = SweepLanguage.selection
        if self == .stop {
            return language("I couldn’t confirm a stop. Use the button on the Cube to stop it.")
        }
        return language("Open Sweep and check that you’re signed in and connected.")
    }
}

@MainActor
protocol ShortcutPortal: AnyObject {
    func respond(to request: CubeRequest) async throws -> String?
}

// Wait only for the first mount and authenticated frame. No command is saved
// for a later sign-in, replacement page, or network recovery.
@MainActor
final class ShortcutRouter {
    static let shared = ShortcutRouter()
    private weak var portal: (any ShortcutPortal)?
    private enum State { case opening, ready, blocked }
    private var state = State.opening
    private var generation = 0
    private var stopping = false

    func attach(_ next: any ShortcutPortal) {
        if let portal { invalidate(portal) }
        portal = next
    }

    func invalidate(_ sender: any ShortcutPortal) {
        guard sender === portal else { return }
        generation += 1
        state = .blocked
    }

    func ready(_ sender: any ShortcutPortal) {
        guard sender === portal else { return }
        state = .ready
    }

    func run(_ request: CubeRequest, wait: Duration = .seconds(4)) async -> String {
        if request == .stop {
            guard !stopping else { return request.unavailable }
            stopping = true
        }
        defer { if request == .stop { stopping = false } }
        let session = generation
        let clock = ContinuousClock()
        let deadline = clock.now.advanced(by: wait)
        while state == .opening && clock.now < deadline {
            do { try await Task.sleep(for: .milliseconds(50)) }
            catch { return request.unavailable }
        }
        guard !Task.isCancelled, clock.now < deadline, session == generation, state == .ready,
              let portal, let reply = try? await portal.respond(to: request),
              !reply.isEmpty, session == generation, !Task.isCancelled else {
            return request.unavailable
        }
        return reply
    }
}

#if os(iOS)
struct CubeStatusIntent: AppIntent {
    static var title: LocalizedStringResource = "Check Cube Status"
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
    static var openAppWhenRun = true

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let reply = await ShortcutRouter.shared.run(.status)
        return .result(dialog: "\(reply)")
    }
}

struct DueRoomsIntent: AppIntent {
    static var title: LocalizedStringResource = "Check Rooms Due for Cleaning"
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
    static var openAppWhenRun = true

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let reply = await ShortcutRouter.shared.run(.due)
        return .result(dialog: "\(reply)")
    }
}

struct PlanRoomIntent: AppIntent {
    static var title: LocalizedStringResource = "Plan a Room Cleaning"
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
    static var openAppWhenRun = true

    @Parameter(title: "Room", requestValueDialog: "Which room would you like to plan?")
    var room: String

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let reply = await ShortcutRouter.shared.run(.plan(room))
        return .result(dialog: "\(reply)")
    }
}

struct PlanKitchenIntent: AppIntent {
    static var title: LocalizedStringResource = "Plan the Kitchen"
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
    static var openAppWhenRun = true

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let reply = await ShortcutRouter.shared.run(.plan("Kitchen"))
        return .result(dialog: "\(reply)")
    }
}

struct StopCubeIntent: AppIntent {
    static var title: LocalizedStringResource = "Stop the Cube"
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
    static var openAppWhenRun = true

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let reply = await ShortcutRouter.shared.run(.stop)
        return .result(dialog: "\(reply)")
    }
}

struct SweepShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: CubeStatusIntent(),
                    phrases: ["What is my Cube doing in \(.applicationName)", "Cube status in \(.applicationName)"],
                    shortTitle: "Cube Status", systemImageName: "info.circle")
        AppShortcut(intent: DueRoomsIntent(),
                    phrases: ["Which rooms are due in \(.applicationName)"],
                    shortTitle: "Rooms Due", systemImageName: "calendar")
        AppShortcut(intent: PlanRoomIntent(),
                    phrases: ["Plan a room in \(.applicationName)"],
                    shortTitle: "Plan a Room", systemImageName: "map")
        AppShortcut(intent: PlanKitchenIntent(),
                    phrases: ["Plan the kitchen in \(.applicationName)"],
                    shortTitle: "Plan the Kitchen", systemImageName: "fork.knife")
        AppShortcut(intent: StopCubeIntent(),
                    phrases: ["Stop the Cube in \(.applicationName)", "Stop my Cube in \(.applicationName)"],
                    shortTitle: "Stop the Cube", systemImageName: "stop.circle")
    }
}
#endif
