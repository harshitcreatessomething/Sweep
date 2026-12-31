import Foundation

@MainActor
private final class MockPortal: ShortcutPortal {
    var calls: [CubeRequest] = []
    var onCall: (() -> Void)?
    var reply: String? = "Only for this session"

    func respond(to request: CubeRequest) async throws -> String? {
        calls.append(request)
        onCall?()
        return reply
    }
}

@main
struct ShortcutChecks {
    @MainActor static func main() async {
        let portal = MockPortal()
        let router = ShortcutRouter()
        let name = #"Kitchen"); stop() //"#
        let plan = CubeRequest.plan(name)
        precondition(plan.arguments["action"] as? String == "plan")
        precondition(plan.arguments["room"] as? String == name)
        precondition(CubeRequest.stop.arguments["room"] is NSNull)
        precondition(plan.showControls && CubeRequest.stop.showControls)
        precondition(!CubeRequest.status.showControls && !CubeRequest.due.showControls)

        // The web view may mount after the intent starts. Deliver only once.
        Task { @MainActor in
            router.attach(portal)
            router.ready(portal)
        }
        let answer = await router.run(plan)
        precondition(answer == portal.reply && portal.calls == [plan])
        portal.reply = nil
        _ = await router.run(.stop)
        precondition(portal.calls == [plan, .stop])

        // Signing out while waiting must cancel even if another frame arrives immediately.
        let opening = ShortcutRouter()
        opening.attach(portal)
        Task { @MainActor in
            opening.invalidate(portal)
            opening.ready(portal)
        }
        _ = await opening.run(.stop)
        precondition(portal.calls.count == 2)

        // Never speak an answer from the prior session or retry in the new one.
        portal.reply = "Private status"
        portal.onCall = {
            router.invalidate(portal)
            router.ready(portal)
        }
        let discarded = await router.run(.status)
        precondition(discarded != portal.reply && portal.calls == [plan, .stop, .status])
        portal.onCall = nil
        router.invalidate(portal)
        _ = await router.run(.stop)
        precondition(portal.calls.count == 3)

        let timeout = ShortcutRouter()
        timeout.attach(portal)
        _ = await timeout.run(.stop, wait: .milliseconds(1))
        timeout.ready(portal)
        precondition(portal.calls.count == 3)
        let replacement = MockPortal()
        timeout.attach(replacement)
        timeout.ready(portal)
        _ = await timeout.run(.stop)
        precondition(replacement.calls.isEmpty && portal.calls.count == 3)
        timeout.ready(replacement)
        _ = await timeout.run(.due)
        precondition(replacement.calls == [.due])
        print("Checked shortcut handoff, timeout, session changes and one-shot delivery.")
    }
}
