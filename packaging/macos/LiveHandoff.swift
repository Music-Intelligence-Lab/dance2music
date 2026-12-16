import Foundation

/// A link supplies settings only. Neither the browser destination nor a launch
/// command comes from the caller, even when the local service is already up.
struct LiveHandoff {
    static let home = URL(string: "http://127.0.0.1:5092/live/")!
    private static let prefix = "dance2music://mrt3/live/?"
    enum Failure: Error { case invalidLink, missingSchema }

    private static func accepts(_ token: String, rule: [String: Any]) -> Bool {
        if let range = rule["range"] as? [Double], range.count == 3, range[2] > 0 {
            // The schema uses whole and half steps, exactly representable in Double.
            return stride(from: range[0], through: range[1], by: range[2]).contains { value in
                token == (value.rounded() == value ? String(Int(value)) : String(value))
            }
        }
        let values = rule["values"] as? [String]
            ?? (rule["values"] as? [String: Any]).map { Array($0.keys) } ?? []
        // The only reserved character in a portable setting is the plus in hits+bounce.
        return values.contains { $0.replacingOccurrences(of: "+", with: "%2B") == token }
    }

    static func destination(_ link: String, schemaURL: URL?) throws -> URL {
        guard link.utf8.count <= 1024, link.utf8.allSatisfy({ $0 < 128 }),
              link.hasPrefix(prefix) else { throw Failure.invalidLink }
        guard let schemaURL, let data = try? Data(contentsOf: schemaURL),
              let schema = try? JSONSerialization.jsonObject(with: data) as? [String: [String: Any]],
              !schema.isEmpty else { throw Failure.missingSchema }
        let query = link.dropFirst(prefix.count)
        var seen = Set<String>()
        for field in query.split(separator: "&", omittingEmptySubsequences: false) {
            let parts = field.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            guard parts.count == 2, let rule = schema[String(parts[0])],
                  seen.insert(String(parts[0])).inserted,
                  accepts(String(parts[1]), rule: rule) else { throw Failure.invalidLink }
        }
        guard !seen.isEmpty, let url = URL(string: "\(home)?\(query)#mrt3") else {
            throw Failure.invalidLink
        }
        return url
    }

    // During setup keep only the most recent valid snapshot. A rejected link
    // must never fall through to the ordinary startup tab.
    private var pending: URL? = home
    private var opening: URL?
    private var lastOpened: (url: URL, time: TimeInterval)?

    mutating func receive(_ urls: [URL], schemaURL: URL?,
                          now: TimeInterval = ProcessInfo.processInfo.systemUptime) throws {
        if pending == Self.home { pending = nil }
        guard urls.count == 1 else { throw Failure.invalidLink }
        let url = try Self.destination(urls[0].absoluteString, schemaURL: schemaURL)
        if opening == url { return }
        if let lastOpened, lastOpened.url == url, now - lastOpened.time < 2 { return }
        pending = url
    }

    mutating func begin(manual: Bool = false) -> URL? {
        guard opening == nil else { return nil }
        opening = pending ?? (manual ? Self.home : nil)
        pending = nil
        return opening
    }

    /// Returns true if a different request arrived while Chrome was launching.
    mutating func finish(success: Bool,
                         now: TimeInterval = ProcessInfo.processInfo.systemUptime) -> Bool {
        guard let opening else { return false }
        self.opening = nil
        let more = pending != nil
        if success { lastOpened = (opening, now) }
        else if !more { pending = opening }
        return more
    }
}
