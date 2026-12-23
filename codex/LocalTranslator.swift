import Foundation
import Translation

// Port of honyaku-pane's prose filter. Never submit code, links or file names as prose.
struct Span: Hashable {
    let text: String
    let keep: Bool
    init(_ text: String, keep: Bool = false) {
        self.text = text
        self.keep = keep
    }
}

struct Sentence: Hashable {
    var parts: [Span]
    var source: String { parts.map(\.text).joined() }

    var needsTranslation: Bool {
        let prose = parts.filter { !$0.keep }.map(\.text).joined(separator: " ")
        let japanese = prose.unicodeScalars.filter { (0x3040...0x30ff).contains($0.value)
            || (0x3400...0x9fff).contains($0.value) }.count
        let words = prose.matches(of: /[A-Za-z][A-Za-z'’-]+/)
        let length = words.reduce(0) { $0 + $1.output.count }
        return length > japanese * 3 && (words.count >= 2 ||
            ["done", "tests", "summary", "result", "status", "changes", "verification", "failed",
             "passed", "details", "files", "notes", "next", "updated", "completed", "error", "errors",
             "cause", "impact", "fix", "results", "check", "warning", "pending", "skipped"]
                .contains(words.first?.output.lowercased() ?? ""))
    }

    // Keep the original if the operating system drops a protected run or changes a number.
    func checked(_ text: String) -> String? {
        let output = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !output.isEmpty, output != source,
              output.contains(where: { $0.isLetter && !$0.isASCII }) else { return nil }
        for (token, runs) in Dictionary(grouping: parts.filter(\.keep), by: \.text) {
            if output.components(separatedBy: token).count - 1 < runs.count { return nil }
        }
        func numbers(_ s: String) -> [String] {
            s.matches(of: /[0-9]+(?:[.,][0-9]+)*/).map {String($0.output)}.sorted()
        }
        // Apple can render "second" as "2番目". Only match extra digits in
        // Japanese ordinal expressions and never waive a literal source number.
        var remaining = numbers(output)
        for literal in numbers(source) {
            guard let i = remaining.firstIndex(of: literal) else { return nil }
            remaining.remove(at: i)
        }
        if remaining.isEmpty { return output }
        let ordinals = ["first", "second", "third", "fourth", "fifth", "sixth",
                        "seventh", "eighth", "ninth", "tenth"]
        var words = source.lowercased().matches(of: /[a-z]+/).map { String($0.output) }
        var labels = output.matches(of: /[0-9]+(?:番目|つ目)|第[0-9]+/).compactMap {
            numbers(String($0.output)).first
        }
        for extra in remaining {
            guard let n = Int(extra), (1...ordinals.count).contains(n),
                  let word = words.firstIndex(of: ordinals[n-1]),
                  let label = labels.firstIndex(of: extra) else { return nil }
            words.remove(at: word)
            labels.remove(at: label)
        }
        return output
    }

    var input: AttributedString {
        var input = AttributedString()
        for part in parts {
            var string = AttributedString(part.text)
            if part.keep { string.translation.skipsTranslation = true }
            input.append(string)
        }
        return input
    }

    // Split completed sentences as they arrive. A growing last sentence cannot invalidate
    // an earlier translation. Tokens marked by AX (inline code and links) stay atomic.
    static func split(_ parts: [Span]) -> [Sentence] {
        var result = [Sentence]()
        var current = [Span]()
        func finish() {
            if !current.isEmpty { result.append(Sentence(parts: current)) }
            current = []
        }
        func add(_ text: Substring) {
            var tail = text
            while let boundary = tail.firstMatch(of: /[.!?]+(?:[”"’)]*)\s+|\n+/) {
                let head = tail[..<boundary.range.upperBound]
                if !["e.g.", "i.e.", "Mr.", "Dr.", "vs."].contains(where: {
                    head.trimmingCharacters(in: .whitespaces).hasSuffix($0)
                }) {
                    current.append(Span(String(head)))
                    finish()
                } else { current.append(Span(String(head))) }
                tail = tail[boundary.range.upperBound...]
            }
            if !tail.isEmpty { current.append(Span(String(tail))) }
        }
        for part in parts where !part.text.isEmpty {
            if part.keep { current.append(part); continue }
            var rest = part.text[...]
            let protected = #/https?://[^\s]+|\x60[^\x60]+\x60|[\w.+-]+@[\w.-]+|(?:~|\.{0,2})?/[^\s,;]+|\b[\w-]+(?:\.[\w-]+)+\b|\b(?:Codex|GitHub|ChatGPT|OpenAI|macOS|SwiftUI|Swift|Xcode|TypeScript|JavaScript|Python|Node\.js|Claude Code)\b/#
            for match in part.text.matches(of: protected) {
                add(rest[..<match.range.lowerBound])
                current.append(Span(String(match.output), keep: true))
                rest = rest[match.range.upperBound...]
            }
            add(rest)
        }
        finish()
        return result
    }
}

@MainActor final class LocalTranslator {
    private let session: TranslationSession
    private var saved: [Sentence: String] = [:]
    private var insertionOrder = [Sentence]()
    private var failures: [Sentence: Date] = [:]

    static func installed() async -> LocalTranslator? {
        let en = Locale.Language(identifier: "en")
        let ja = Locale.Language(identifier: "ja")
        let status = await LanguageAvailability(preferredStrategy: .highFidelity).status(from: en, to: ja)
        guard status == .installed else { return nil }
        return LocalTranslator(session: TranslationSession(installedSource: en, target: ja,
                                                          preferredStrategy: .highFidelity))
    }

    private init(session: TranslationSession) { self.session = session }

    func get(_ key: Sentence) -> String? { saved[key] }

    func pending(_ key: Sentence) -> Bool {
        saved[key] == nil && (failures[key] ?? .distantPast) < Date()
    }

    @discardableResult
    func translate(_ key: Sentence) async -> String? {
        if !pending(key) { return saved[key] }
        guard let response = try? await session.translate(key.input),
              let result = key.checked(response.targetText) else {
            if failures.count > 100 { failures.removeAll() }
            failures[key] = Date().addingTimeInterval(60)
            return nil
        }
        if insertionOrder.count >= 500 { saved.removeValue(forKey: insertionOrder.removeFirst()) }
        insertionOrder.append(key)
        saved[key] = result
        failures[key] = nil
        return result
    }
}
