import AppKit
import ApplicationServices

struct Block: Equatable {
    let frame: CGRect  // Global Accessibility coordinates, y down
    let parts: [Span]
    var heading = false
    var interactive = false
}

private func value(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &result) == .success else { return nil }
    return result
}

// One IPC round trip per node. Do not request values of input fields.
private struct Node {
    let element: AXUIElement
    let frame: CGRect
    let role: String
    let subrole: String
    let classes: [String]
    let children: [AXUIElement]
    static let keys = ["AXFrame", "AXRole", "AXSubrole", "AXDOMClassList", "AXChildren"] as CFArray

    init?(_ e: AXUIElement) {
        var data: CFArray?
        guard AXUIElementCopyMultipleAttributeValues(e, Self.keys, [], &data) == .success,
              let v = data as? [AnyObject], v.count == 5, let r = v[1] as? String,
              CFGetTypeID(v[0]) == AXValueGetTypeID() else { return nil }
        var rect = CGRect.zero
        guard AXValueGetValue(v[0] as! AXValue, .cgRect, &rect) else { return nil }
        element = e
        role = r
        frame = rect
        subrole = v[2] as? String ?? ""
        classes = v[3] as? [String] ?? []
        children = v[4] as? [AXUIElement] ?? []
    }

    func has(_ prefix: String) -> Bool { classes.contains { $0.hasPrefix(prefix) } }
    var text: String { role == "AXStaticText" ? (value(element, "AXValue") as? String ?? "") : "" }
    var skip: Bool {
        has("bg-user-message") || has("text-user-message") || has("group/activity-header")
            || has("CodeBlock") || has("group/block-actions") || has("sr-only")
            || ["AXButton","AXCheckBox","AXColumn","AXPopUpButton","AXTextArea","AXTextField","AXListMarker"].contains(role)
    }

    // Don't paint over nested lists, code blocks, buttons or widgets. AXLink labels
    // and inline code remain verbatim, and a pointer over the row reveals the real links.
    func spans(into runs: inout [Span], interactive: inout Bool, keep: Bool = false, depth: Int = 0) -> Bool {
        guard depth < 12 else { return false }
        if role == "AXListMarker" { return true }
        if role == "AXStaticText" {
            let s = text
            if !s.isEmpty { runs.append(Span(s, keep: keep)) }
            return true
        }
        if skip || role == "AXList" || role == "AXImage" || role == "AXTable" { return false }
        if role == "AXLink" { interactive = true }
        let fixed = keep || role == "AXLink" || subrole == "AXCodeStyleGroup" || has("InlineCode") || has("font-mono")
        let nodes = children.compactMap(Node.init)
        guard nodes.count == children.count else { return false }
        for (index, n) in nodes.enumerated() {
            // This version of Codex also exposes inline code as an isolated AXStaticText
            // with no semantic tag. Protect an unpadded token between adjacent text runs.
            let adjacent = (index > 0 && nodes[index-1].role == "AXStaticText")
                || (index+1 < nodes.count && nodes[index+1].role == "AXStaticText")
            if adjacent && n.role == "AXStaticText" {
                let t = n.text
                if !t.isEmpty, t == t.trimmingCharacters(in: .whitespacesAndNewlines),
                   t.first?.isPunctuation != true || t.count > 1 {
                    runs.append(Span(t, keep: true))
                    continue
                }
            }
            guard n.spans(into: &runs, interactive: &interactive, keep: fixed, depth: depth+1)
            else { return false }
        }
        return true
    }

    func collect(inside clip: CGRect, into blocks: inout [Block], depth: Int = 0) {
        guard depth < 12, !skip, frame.height > 5, frame.intersects(clip) else { return }
        let cell = role == "AXCell"
        if has("markdown-prose-text") || role == "AXHeading" || cell {
            var spans = [Span]()
            var link = false
            if self.spans(into: &spans, interactive: &link), !spans.isEmpty {
                // AX reports only the visible strip of some partially scrolled paragraphs.
                guard frame.minY > clip.minY, frame.maxY <= clip.maxY, frame.width >= 32,
                      frame.minX >= clip.minX, frame.maxX <= clip.maxX else { return }
                let area = cell ? frame.insetBy(dx: 2, dy: 1) : frame
                blocks.append(Block(frame: area, parts: spans, heading: role == "AXHeading", interactive: link))
                return
            }
        }
        guard ["AXList","AXTable","AXRow","AXGroup","AXCell"].contains(role) else { return }
        for e in children { Node(e)?.collect(inside: clip, into: &blocks, depth: depth+1) }
    }
}

struct Scan {
    var gutter = CGRect.zero
    var left: CGFloat = 0
    var found = false
    var blocks = [Block]()
}

final class Transcript {
    static let bundleID = "com.openai.codex"
    let app: AXUIElement
    private var cached: (window: AXUIElement, scroll: AXUIElement)?
    init(pid: pid_t) {
        app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.12)
    }

    private func region(_ n: Node, depth: Int = 0) -> Node? {
        if n.classes.contains("thread-scroll-container") { return n }
        guard depth < 33, n.frame.width > 190, n.frame.height > 80,
              n.subrole != "AXLandmarkComplementary", !n.skip else { return nil }
        for e in n.children {
            if let child = Node(e), let match = region(child, depth: depth + 1) { return match }
        }
        return nil
    }

    private func scroll(_ window: AXUIElement) -> Node? {
        if let cached, CFEqual(cached.window,window), let n = Node(cached.scroll),
           n.has("thread-scroll-container"), n.frame.height > 80 { return n }
        guard let w = Node(window), let n = region(w) else { return nil }
        cached = (window,n.element)
        return n
    }

    // Only enter an assistant turn after the visually hidden speaker heading.
    // An unfamiliar transcript structure, locale or new user heading turns painting off.
    static func assistant(_ label: String) -> Bool {
        let name = label.replacingOccurrences(of: " ", with: "").lowercased()
        return ["chatgptの発言:", "codexの発言:", "chatgptsaid:", "codexsaid:", "assistantsaid:"].contains(name)
    }

    func read() -> Scan {
        guard let w = value(app,"AXFocusedWindow"), CFGetTypeID(w) == AXUIElementGetTypeID(),
              let scroll = scroll(w as! AXUIElement) else { return Scan() }
        let sections = scroll.children.compactMap(Node.init)
        guard let content = sections.first(where: { $0.has("transcriptContent-") }),
              let footer = sections.first(where: { $0.has("footer-") }) else { return Scan() }
        var clip = scroll.frame
        clip.size.height = min(clip.maxY, footer.frame.minY) - clip.minY
        clip.origin.y += 26
        clip.size.height -= 26
        guard clip.height > 0 else { return Scan() }
        var blocks = [Block]()
        var sawSpeaker = false
        var isAssistant = false
        func walk(_ n: Node, depth: Int) {
            guard depth < 7 else { return }
            if n.role == "AXHeading" && n.has("sr-only") {
                let label = n.children.compactMap { Node($0)?.text }.joined()
                isAssistant = Self.assistant(label)
                sawSpeaker = true
                return
            }
            if n.has("bg-user-message") { isAssistant = false; return }
            guard !n.skip else { return }
            if n.has("markdown-prose-text") || n.role == "AXHeading" || n.role == "AXList"
                || n.has("TableContainer-") || n.role == "AXTable" {
                if isAssistant { n.collect(inside: clip, into: &blocks) }
                return
            }
            guard n.role == "AXGroup", !n.has("group/app-widget"), n.frame.height > 4 else { return }
            for e in n.children { if let node = Node(e) { walk(node, depth: depth+1) } }
        }
        walk(content, depth: 0)
        let gutter = CGRect(x: content.frame.minX + 16, y: clip.minY + 6, width: 0, height: 22)
        return Scan(gutter: gutter, left: clip.minX, found: sawSpeaker, blocks: blocks)
    }
}
