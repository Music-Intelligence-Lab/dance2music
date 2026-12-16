// Run from the repository root on macOS:
// xcrun swiftc -parse-as-library packaging/macos/LiveHandoff.swift tests/LiveHandoffTests.swift -o /tmp/d2m-handoff && /tmp/d2m-handoff
import Foundation

@main
struct LiveHandoffTests {
    static let schema = URL(fileURLWithPath: "web/live/settings-link.json")
    static let prefix = "dance2music://mrt3/live/?"
    static let local = "http://127.0.0.1:5092/live/?"

    static func main() throws {
        let all = "sphere=off&mirror=on&scene=magenta&piano-listening=piano-only&piano-keys=far"
            + "&harmony=twofive_alt&root=midpoint&timbre=glass&drums=hits%2Bbounce"
            + "&accent=up&sync=-200&hands=far&energy=0.5&preset=sphere-gentle"
        let link = URL(string: prefix + all)!
        let target = try LiveHandoff.destination(link.absoluteString, schemaURL: schema)
        precondition(target.absoluteString == local + all + "#mrt3")
        let invalid = ["", "scene=magenta&", "scene=magenta#x", "scene=magenta&scene=none",
                       "preset=custom", "timbre=%67lass", "sync=205", "energy=0.50", "sync=-0",
                       "sync=1", "sync=0&start=1", "drums=hits+bounce", "drums=hits%2bbounce",
                       "url=https://example.org", "scene=magenta\n", String(repeating: "a", count: 1025)]
        for value in invalid {
            let result = try? LiveHandoff.destination(prefix + value, schemaURL: schema)
            precondition(result == nil, value)
        }
        var handoff = LiveHandoff()
        let malformed = URL(string: "dance2music://user@mrt3:80/live/?scene=models")!
        do {
            try handoff.receive([malformed], schemaURL: schema)
            preconditionFailure("Accepted a different authority")
        } catch LiveHandoff.Failure.invalidLink {}
        do {
            try handoff.receive([link], schemaURL: nil)
            preconditionFailure("Accepted a link with a missing schema")
        } catch LiveHandoff.Failure.missingSchema {}
        precondition(handoff.begin() == nil)

        // A normal launch still opens Live. During setup only the latest link
        // waits for Chrome, and a failed Chrome launch can be retried.
        handoff = LiveHandoff()
        precondition(handoff.begin() == LiveHandoff.home)
        precondition(!handoff.finish(success: true, now: 0))
        let edited = URL(string: prefix + "energy=12&sync=200")!
        handoff = LiveHandoff()
        try handoff.receive([edited], schemaURL: schema)
        try handoff.receive([link], schemaURL: schema)
        precondition(handoff.begin() == target)
        precondition(!handoff.finish(success: false))
        precondition(handoff.begin(manual: true) == target)
        try handoff.receive([link], schemaURL: schema)
        precondition(!handoff.finish(success: true, now: 10))
        try handoff.receive([link], schemaURL: schema, now: 11)
        precondition(handoff.begin() == nil)
        try handoff.receive([link], schemaURL: schema, now: 13)
        precondition(handoff.begin() == target)
        try handoff.receive([edited], schemaURL: schema, now: 13)
        precondition(handoff.begin() == nil)
        precondition(handoff.finish(success: true, now: 13))
        precondition(handoff.begin()?.absoluteString == local + "energy=12&sync=200#mrt3")
        print("PASS Swift handoff validation, startup, retry and repeated clicks")
    }
}
