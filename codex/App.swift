import AppKit
import Darwin

/// The hook checks both the lock and the state. A crashed process releases the lock.
/// No source text or translations are written to disk.
final class State {
    private let fd: Int32
    private var previous = ""
    init?() {
        let url = URL(fileURLWithPath: CommandLine.arguments[0]).deletingLastPathComponent().appendingPathComponent("state")
        fd = open(url.path, O_RDWR | O_CREAT | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0, flock(fd, LOCK_EX | LOCK_NB) == 0 else { return nil }
        set("starting")
    }
    func set(_ state: String) {
        guard previous != state else { return }
        previous = state
        let bytes = Array("\(state) \(getpid())\n".utf8)
        _ = bytes.withUnsafeBytes { pwrite(fd, $0.baseAddress, $0.count, 0) }
        ftruncate(fd, off_t(bytes.count))
    }
}

@MainActor final class Controller: NSObject, NSApplicationDelegate {
    let state: State
    let host: NSRunningApplication
    let transcript: Transcript
    private var display: Display?
    private lazy var toggle = LanguageButton(target: self, action: #selector(switchMode))
    private var lastScan = Scan()
    private var observerAX: AXObserver?
    private var changed = true
    private var paused = false
    private var suspendedUntil = Date.distantPast
    private var scrollPause = ScrollPause()
    private var monitor: Any?
    private var observer: Any?
    private let plugin = ProcessInfo.processInfo.environment["HONYAKU_PLUGIN_ROOT"]
    private var nextPluginCheck = Date.distantPast
    private var lastCheck = Date.distantPast
    private var lastChange = Date.distantPast

    init(_ host: NSRunningApplication, state: State) {
        self.host = host
        self.state = state
        transcript = Transcript(pid: host.processIdentifier)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard AXIsProcessTrusted() else { fail("access"); return }
        Task {
            guard let local = await LocalTranslator.installed() else { fail("model"); return }
            display = Display(local)
            observe()
            // Pay the first translation cost while Codex is still processing the request.
            await local.translate(Sentence(parts:[Span("The translation is ready.")]))
        }
    }

    private func observe() {
        let result = AXObserverCreate(host.processIdentifier, { _, _, _, context in
            guard let context else { return }
            let controller = Unmanaged<Controller>.fromOpaque(context).takeUnretainedValue()
            MainActor.assumeIsolated { controller.changed = true }
        }, &observerAX)
        if result == .success, let observerAX {
            for event in ["AXLayoutChanged", "AXFocusedWindowChanged", "AXMoved", "AXResized",
                          "AXCreated", "AXUIElementDestroyed", "AXLiveRegionChanged"] {
                AXObserverAddNotification(observerAX, transcript.app, event as CFString,
                                          Unmanaged.passUnretained(self).toOpaque())
            }
            CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observerAX), .commonModes)
        }
        observer = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didDeactivateApplicationNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.clear() }
        }
        // Listen only to scroll and mouse activity. No keystrokes are recorded.
        monitor = NSEvent.addGlobalMonitorForEvents(matching: [.scrollWheel,.leftMouseDragged,.leftMouseDown,.rightMouseDown]) {
            [weak self] event in
            guard let self, self.host.isActive else { return }
            if event.type == .scrollWheel || event.type == .leftMouseDragged {
                self.scrollPause.moved(at: Date())
                self.display?.interrupt()
            } else {
                self.suspendedUntil = Date().addingTimeInterval(event.type == .rightMouseDown ? 0.65 : 0.12)
            }
            self.clear()
        }
        Timer.scheduledTimer(timeInterval: 0.1, target: self, selector: #selector(tick), userInfo: nil, repeats: true)
        tick()
    }

    private func fail(_ reason: String) {
        state.set(reason)
        NSApp.terminate(nil)
    }

    private func clear() {
        display?.hide()
        if toggle.isVisible { toggle.orderOut(nil) }
        changed = true
    }

    @objc private func switchMode() {
        paused.toggle()
        if paused { display?.interrupt() }
        changed = true
        lastCheck = .distantPast
        tick()
    }

    @objc private func tick() {
        guard !host.isTerminated else { NSApp.terminate(nil); return }
        if let plugin, Date() >= nextPluginCheck {
            nextPluginCheck = Date().addingTimeInterval(3)
            if !FileManager.default.fileExists(atPath: plugin + "/hook.py") {
                NSApp.terminate(nil)
                return
            }
        }
        guard let display else { return }
        guard host.isActive else { state.set("inactive"); clear(); return }
        let now = Date()
        if scrollPause.moving(at: now) || suspendedUntil > now || NSEvent.modifierFlags.contains(.option) {
            clear()
            return
        }
        let refresh = changed || display.dirty || now.timeIntervalSince(lastChange) < 0.5
        if refresh || now.timeIntervalSince(lastCheck) >= 0.55 {
            lastCheck = now
            changed = false
            guard AXIsProcessTrusted() else { state.set("access"); clear(); return }
            let scan = transcript.read()
            guard scan.found, host.isActive else {
                state.set("idle")
                clear()
                changed = false
                lastScan = Scan()
                display.prepare([])
                return
            }
            if scan.blocks != lastScan.blocks {
                lastChange = now
                display.prepare(scan.blocks)
            }
            lastScan = scan
            state.set(paused ? "paused" : "ready")
        }
        if lastScan.found, display.hasEnglish || paused {
            toggle.show(nextTo: lastScan.gutter, left: lastScan.left, original: paused)
        } else if toggle.isVisible { toggle.orderOut(nil) }
        if paused { display.hide() }
        else { display.update() }
    }
}

@main struct App {
    @MainActor static func main() {
        guard let host = NSRunningApplication.runningApplications(withBundleIdentifier: Transcript.bundleID).first,
              let state = State() else { return }
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let controller = Controller(host, state: state)
        app.delegate = controller
        withExtendedLifetime(controller) { app.run() }
    }
}
