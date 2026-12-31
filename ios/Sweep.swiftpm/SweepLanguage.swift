import Foundation

// Column order follows SweepText.json, shared with the hosted page.
// English keys also keep the app usable if a translation is missing.
enum SweepLanguage: String, CaseIterable {
    case en, fr, es, de, hi, gu

    var name: String {
        switch self {
        case .en: "English"
        case .fr: "Français"
        case .es: "Español"
        case .de: "Deutsch"
        case .hi: "हिन्दी"
        case .gu: "ગુજરાતી"
        }
    }

    var locale: Locale { Locale(identifier: rawValue) }

    static var selection: Self {
        Self(rawValue: UserDefaults.standard.string(forKey: "sweep.language") ?? "") ?? preferred()
    }

    static func preferred(_ languages: [String] = Locale.preferredLanguages) -> Self {
        for identifier in languages {
            let code = identifier.prefix { $0 != "-" && $0 != "_" }.lowercased()
            if let language = Self(rawValue: code) { return language }
        }
        return .en
    }

    private static let strings: [String: [String]] = {
        #if SWIFT_PACKAGE
        let bundle = Bundle.module
        #else
        let bundle = Bundle.main
        #endif
        guard let url = bundle.url(forResource: "SweepText", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let table = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return table.compactMapValues { $0 as? [String] }
    }()

    func callAsFunction(_ key: String, _ value: String? = nil) -> String {
        let text: String
        if self != .en, let row = Self.strings[key], row.count == Self.allCases.count - 1,
           let index = Self.allCases.firstIndex(of: self), !row[index - 1].isEmpty {
            text = row[index - 1]
        } else {
            text = key
        }
        guard let value else { return text }
        // Insert a name once. A room named "{0}" is never another template.
        return text.replacingOccurrences(of: "{0}", with: value)
    }

    // CLDR cardinal rules for non-negative integers in the six supported locales.
    func singular(_ count: Int) -> Bool {
        count == 1 || count == 0 && [Self.fr, .hi, .gu].contains(self)
    }

    func counted(_ count: Int, _ one: String, _ other: String) -> String {
        self(singular(count) ? one : other, count.formatted(.number.locale(locale)))
    }

    func area(_ value: Double, spoken: Bool = false) -> String {
        let amount = value.formatted(.number.locale(locale).precision(.fractionLength(1)))
        return spoken ? self("About {0} square metres", amount) : self("≈ {0} m²", amount)
    }

    func status(_ state: String, label: String? = nil) -> String {
        // A room can have the same name as a status. Translate only the explicit
        // label and leave the entire room suffix untouched.
        if let label, state == label || state.hasPrefix(label + " · ") {
            let translated = label.components(separatedBy: " · ").map { self($0) }.joined(separator: " · ")
            return translated + String(state.dropFirst(label.count))
        }
        // Legacy hosts send only the compact line.
        var parts = state.components(separatedBy: " · ")
        let charging = parts[0] == "Charging"
        parts[0] = self(parts[0])
        if charging, parts.count > 1,
           ["Cleaning", "Robot reported a fault", "Washing mop", "Returning to dock", "Status unknown"].contains(parts[1]) {
            parts[1] = self(parts[1])
        }
        return parts.joined(separator: " · ")
    }
}
