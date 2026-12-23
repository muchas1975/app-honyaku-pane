import AppKit

/// The panels never take keyboard focus, accept mouse events or edit the original message.
@MainActor final class Pane: NSPanel {
    private let label = NSTextField(labelWithString: "")
    private(set) var last = ""
    private var lastHeading = false

    init() {
        super.init(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
                   backing: .buffered, defer: false)
        isOpaque = true
        hasShadow = false
        hidesOnDeactivate = false
        ignoresMouseEvents = true
        animationBehavior = .none
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle, .transient]
        backgroundColor = .textBackgroundColor
        label.lineBreakMode = .byWordWrapping
        label.maximumNumberOfLines = 0
        label.isSelectable = false
        label.cell?.wraps = true
        label.cell?.isScrollable = false
        contentView?.addSubview(label)
    }

    /// Return to native text instead of truncating a translation that does not fit.
    func display(_ text: String, in rect: CGRect, heading: Bool) -> Bool {
        guard let screen = NSScreen.screens.first else { return false }
        let area = CGRect(x: rect.minX, y: screen.frame.maxY - rect.maxY,
                          width: rect.width, height: rect.height)
        if isVisible && frame == area && last == text && lastHeading == heading { return true }
        let width = area.width - 4
        label.stringValue = text
        label.textColor = .labelColor
        for size in stride(from: heading ? 17 : 15, through: 11, by: -1) {
            label.font = .systemFont(ofSize: CGFloat(size), weight: heading ? .semibold : .regular)
            let needed = label.cell!.cellSize(forBounds: NSRect(x: 0, y: 0, width: width, height: 10000))
            if ceil(needed.height) > area.height || ceil(needed.width) > area.width { continue }
            setFrame(area, display: false)
            label.frame = NSRect(x: 0, y: floor((area.height - needed.height)/2),
                                 width: width, height: ceil(needed.height))
            last = text
            lastHeading = heading
            if !isVisible { orderFrontRegardless() }
            contentView?.displayIfNeeded()
            return true
        }
        hide()
        return false
    }
    func hide() {
        if isVisible { orderOut(nil) }
        last = ""
        label.stringValue = ""
    }
}

/// Each scroll or drag postpones the next read, including trackpad inertia.
/// Option only hides the overlays. It never starts a new settling interval.
struct ScrollPause {
    private var until = Date.distantPast
    mutating func moved(at time: Date) {
        until = time.addingTimeInterval(0.35)
    }
    func moving(at time: Date) -> Bool { time < until }
}

/// Cache each sentence as it finishes. Publish only a complete viewport, after
/// the controller has re-read the current text and coordinates on the next tick.
@MainActor final class Display {
    private let translator: LocalTranslator
    private(set) var panels = [Pane]()
    private(set) var busy = false
    private(set) var dirty = false
    private var generation = 0
    private var prepared = [Block]()
    private var sentences = [[Sentence]]()
    private var required = [Sentence]()
    private var rendered = [(Block, String)]()
    var hasEnglish: Bool { !prepared.isEmpty }

    init(_ translator: LocalTranslator) { self.translator = translator }

    func prepare(_ blocks: [Block]) {
        let pairs = blocks.compactMap { block -> (Block, [Sentence])? in
            let list = Sentence.split(block.parts)
            return list.contains { $0.needsTranslation } ? (block, list) : nil
        }
        let next = pairs.map { $0.0 }
        guard prepared != next else { return }
        interrupt()
        prepared = next
        sentences = pairs.map { $0.1 }
        var seen = Set<Sentence>()
        required = sentences.joined().filter { $0.needsTranslation && seen.insert($0).inserted }
        rendered = []
        dirty = true
    }

    func hide() {
        for panel in panels where panel.isVisible { panel.hide() }
    }

    func interrupt() {
        generation += 1
        hide()
    }

    func update() {
        dirty = false
        if rendered.isEmpty && !required.isEmpty {
            let pending = required.filter(translator.pending)
            if !pending.isEmpty {
                if !busy { translate(pending) }
                return
            }
            rendered = zip(prepared, sentences).compactMap { block, segments in
                // If the model lost a protected token, leave that whole paragraph in English.
                var text = ""
                for key in segments {
                    if !key.needsTranslation { text += key.source; continue }
                    guard let translated = translator.get(key) else { return nil }
                    text += translated
                }
                return (block, text)
            }
        }
        var visible = 0
        let cursor = NSEvent.mouseLocation
        let y = (NSScreen.screens.first?.frame.maxY ?? 0) - cursor.y
        for (block, text) in rendered {
            if block.interactive && block.frame.insetBy(dx: -3, dy: -3).contains(CGPoint(x:cursor.x,y:y)) { continue }
            if panels.count == visible { panels.append(Pane()) }
            if panels[visible].display(text, in: block.frame, heading: block.heading) { visible += 1 }
        }
        for panel in panels.dropFirst(visible) where panel.isVisible { panel.hide() }
    }

    private func translate(_ pending: [Sentence]) {
        let page = generation
        busy = true
        Task {
            // Yield between sentences so a scroll can abandon the old queue, without
            // cancelling the shared Apple session or blocking the next screenful.
            for key in pending {
                guard generation == page else { break }
                await translator.translate(key)
            }
            busy = false
            dirty = true
        }
    }
}

/// One control in the transcript gutter. Nonactivating so the composer keeps focus.
@MainActor final class LanguageButton: NSPanel {
    private let button = NSButton()
    init(target: AnyObject, action: Selector) {
        super.init(contentRect: .zero, styleMask: [.borderless,.nonactivatingPanel],
                   backing: .buffered, defer: false)
        isOpaque = false
        backgroundColor = .clear
        level = .floating
        hasShadow = false
        hidesOnDeactivate = false
        animationBehavior = .none
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle, .transient]
        button.isBordered = false
        button.setButtonType(.momentaryChange)
        button.target = target
        button.action = action
        button.focusRingType = .none
        button.wantsLayer = true
        button.layer?.cornerRadius = 7
        contentView?.addSubview(button)
    }

    func show(nextTo rect: CGRect, left: CGFloat, original: Bool) {
        guard let screen = NSScreen.screens.first else { return }
        let width = min(34, rect.minX - left - 4)
        guard width >= 13 else { orderOut(nil); return }
        let name = original ? "訳文" : "原文"
        let title = width >= 27 ? name : (original ? "訳" : "英")
        if title != button.title {
            button.attributedTitle = NSAttributedString(string: title, attributes: [
                .font: NSFont.systemFont(ofSize: 11, weight: .medium),
                .foregroundColor: NSColor.controlAccentColor
            ])
            button.toolTip = name + "を表示　⌥を押している間は原文を表示"
            button.setAccessibilityLabel("Codexの" + name + "を表示")
            button.layer?.backgroundColor = NSColor.controlAccentColor.withAlphaComponent(0.11).cgColor
        }
        let area = CGRect(x: left+2, y: screen.frame.maxY - rect.minY - 21, width: width, height: 20)
        if frame != area {
            setFrame(area, display: false)
            button.frame = CGRect(origin: .zero, size: area.size)
        }
        if !isVisible { orderFrontRegardless() }
    }
}
