import AppKit

@MainActor final class TestToggle: NSObject {
    var original = false
    let display: Display
    init(_ display: Display) { self.display = display }
    @objc func press() {
        original.toggle()
        if original { display.hide() } else { display.update() }
    }
}

@main struct Tests {
    @MainActor static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        Task { await runTests(); exit(0) }
        app.run()
        fatalError("Test application stopped early")
    }

    @MainActor static func runTests() async {
        precondition(Transcript.assistant("ChatGPT の発言:"))
        precondition(Transcript.assistant("Codex said:"))
        precondition(!Transcript.assistant("あなたの発言:"))
        precondition(!Transcript.assistant("You said:"))
        precondition(!Transcript.assistant("Unknown"))
        let parts = [Span("I ran "), Span("git status", keep: true),
                     Span(" and checked the output. I did not change the file.")]
        let segments = Sentence.split(parts)
        precondition(segments.count == 2)
        precondition(segments.map(\.source).joined() == parts.map(\.text).joined())
        precondition(segments[0].checked("確認しました。") == nil)
        let sample = "All 12 tests passed, but I haven't deployed the update yet."
        let test = Sentence(parts: [Span(sample)])
        precondition(test.needsTranslation)
        let ordinal = Sentence(parts:[Span("The second paragraph contains 12 items.")])
        precondition(ordinal.checked("2番目の段落には12項目あります。") != nil)
        precondition(ordinal.checked("3番目の段落には12項目あります。") == nil)
        precondition(ordinal.checked("2番目の段落には13項目あります。") == nil)
        precondition(ordinal.checked("2番目の段落です。") == nil)
        precondition(ordinal.checked("12項目と2項目があります。") == nil)
        precondition(test.checked("2件のテストに合格しました。") == nil)
        precondition(!Sentence(parts: [Span("アップデートはまだ反映していません。")]).needsTranslation)
        precondition(!Sentence(parts: [Span("npm run test", keep:true)]).needsTranslation)
        let command = Sentence.split([Span("I checked README.md and https://example.org/path")])[0]
        precondition(command.parts.filter(\.keep).map(\.text) == ["README.md","https://example.org/path"])

        guard let engine = await LocalTranslator.installed() else { fatalError("英日翻訳の高品質モデルが未導入") }
        let cold = Date()
        let translation = await engine.translate(test)
        guard let ja = translation else { fatalError("翻訳できません") }
        print("Initial ms:", Int(Date().timeIntervalSince(cold)*1000), ja)
        let warm = Date()
        let answer = await engine.translate(segments[0])
        guard let text = answer, text.contains("git status") else { fatalError("コマンドが欠落") }
        print("Next ms:", Int(Date().timeIntervalSince(warm)*1000), text)
        precondition(engine.get(test) == ja)
        var pause = ScrollPause()
        let start = Date()
        pause.moved(at: start)
        pause.moved(at: start.addingTimeInterval(0.28))
        precondition(pause.moving(at: start.addingTimeInterval(0.61)))
        precondition(!pause.moving(at: start.addingTimeInterval(0.64)))
        let display = Display(engine)
        let area = CGRect(x: -30000,y: -30000,width:736,height:23)
        let b = Block(frame: area, parts: test.parts)
        display.prepare([b])
        display.update()
        guard let pane = display.panels.first else {fatalError("no pane")}
        precondition(pane.isVisible && pane.last == ja && pane.ignoresMouseEvents)
        let toggle = TestToggle(display)
        let control = LanguageButton(target: toggle, action: #selector(TestToggle.press))
        control.show(nextTo: area, left: area.minX - 45, original: false)
        let button = control.contentView!.subviews.first as! NSButton
        precondition(button.title == "原文")
        button.performClick(nil)
        precondition(toggle.original && !pane.isVisible)
        control.show(nextTo: area, left: area.minX - 45, original: true)
        precondition(button.title == "訳文")
        button.performClick(nil)
        precondition(!toggle.original && pane.isVisible && pane.last == ja)
        control.orderOut(nil)
        display.prepare([Block(frame:area,parts:[Span("日本語")])])
        display.update()
        precondition(!pane.isVisible)
        let fresh = ["I checked the logs.", "The update is ready for review."].enumerated().map {
            Block(frame:area.offsetBy(dx:0,dy:CGFloat($0.offset+1)*36), parts:[Span($0.element)])
        }
        let page = [b] + fresh
        display.prepare(page)
        display.update()
        precondition(display.busy)
        var sawIntermediate = false
        let deadline = Date().addingTimeInterval(10)
        while display.busy && Date() < deadline {
            precondition(!display.panels.contains { $0.isVisible })
            if engine.get(Sentence(parts:fresh[0].parts)) != nil { sawIntermediate = true }
            try? await Task.sleep(nanoseconds: 25_000_000)
            display.update()
        }
        precondition(!display.busy && sawIntermediate)
        precondition(display.panels.filter { $0.isVisible }.count == 3)
        display.hide() // Option down
        precondition(!display.panels.contains { $0.isVisible })
        display.update() // Option up, no translation or cooldown
        precondition(!display.busy && display.panels.filter { $0.isVisible }.count == 3)
        let stale = [Span("This is a previous page.")]
        let obsolete = [Span("This sentence should never be translated.")]
        display.prepare([Block(frame:area, parts:stale), Block(frame:area, parts:obsolete)])
        display.update()
        await Task.yield()
        display.interrupt()
        display.prepare([b])
        display.update()
        while display.busy && Date() < deadline {
            try? await Task.sleep(nanoseconds: 20_000_000)
            display.update()
        }
        precondition(!display.busy && engine.get(Sentence(parts:obsolete)) == nil)
        precondition(display.panels.filter { $0.isVisible }.count == 1 && pane.last == ja)
        print("Speaker, content, scroll pause, batch, Option restore, stale page and cache checks passed.")
    }
}
