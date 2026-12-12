import AppKit
import WebKit

// The window has no listener, remote content, arbitrary shell bridge or persistent web storage.
// Keep the list of reviewable sessions native so a page message can't approve its own targets.
final class Orbit: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply,
    WKNavigationDelegate
{
    let python = Bundle.main.object(forInfoDictionaryKey: "OrbitPython") as! String
    let folder = URL(
        fileURLWithPath: Bundle.main.object(forInfoDictionaryKey: "OrbitRoot") as! String,
        isDirectory: true)
    let source = CommandLine.arguments.dropFirst().first ?? "demo"
    let startTidy = CommandLine.arguments.last == "tidy"
    var entry: URL { folder.appendingPathComponent("index.html") }
    var window: NSWindow!
    var reviewed = [String: String]()
    var applying = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(
            self, contentWorld: .page, name: "salvo")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        if #available(macOS 12.0, *) { web.underPageBackgroundColor = .black }

        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1440, height: 900)
        let rect = NSRect(
            x: 0, y: 0, width: min(1560, screen.width * 0.93),
            height: min(990, screen.height * 0.92))
        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .resizable, .miniaturizable, .fullSizeContentView],
            backing: .buffered, defer: false)
        window.minSize = NSSize(width: 740, height: 530)
        window.backgroundColor = .black
        window.title = "Salvo · Orbit"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.contentView = web
        window.center()
        window.isReleasedWhenClosed = false
        web.loadFileURL(entry, allowingReadAccessTo: folder)
        NSApp.applicationIconImage = NSImage(contentsOf: folder.appendingPathComponent("mark.svg"))
        NSApp.mainMenu = menu()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func menu() -> NSMenu {
        let bar = NSMenu()
        let app = NSMenu()
        app.addItem(
            withTitle: "Quit Salvo", action: #selector(NSApp.terminate(_:)), keyEquivalent: "q")
        let edit = NSMenu(title: "Edit")
        for (name, key) in [("Cut", "x"), ("Copy", "c"), ("Paste", "v"), ("Select All", "a")] {
            let selector = name == "Select All" ? "selectAll:" : name.lowercased() + ":"
            edit.addItem(
                withTitle: name, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        let view = NSMenu(title: "Window")
        view.addItem(
            withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)),
            keyEquivalent: "m")
        view.addItem(
            withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        for submenu in [app, edit, view] {
            let item = NSMenuItem()
            item.submenu = submenu
            bar.addItem(item)
        }
        return bar
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func webView(
        _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        let local = navigationAction.request.url?.standardizedFileURL == entry.standardizedFileURL
        decisionHandler(local ? .allow : .cancel)
    }

    func userContentController(
        _ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard message.frameInfo.isMainFrame,
            message.webView?.url?.standardizedFileURL == entry.standardizedFileURL,
            let body = message.body as? [String: Any],
            let action = body["action"] as? String,
            let backend = body["source"] as? String
        else {
            replyHandler(nil, "Only the local Salvo page can access sessions.")
            return
        }
        if action == "start" {
            replyHandler(["backend": source, "tidy": startTidy], nil)
            return
        }
        if action == "fullscreen" {
            window.toggleFullScreen(nil)
            replyHandler([:], nil)
            return
        }
        guard ["herdr", "rex", "tmux"].contains(backend),
            ["list", "refresh", "read", "focus", "plan", "apply"].contains(action)
        else {
            replyHandler(nil, "Unsupported request.")
            return
        }
        var ids: [String] = []
        if action == "read" || action == "focus", let target = body["id"] as? String {
            ids = [target]
        }
        if action == "plan" { reviewed.removeAll() }
        if action == "apply" {
            guard backend == "herdr", !applying, let chosen = body["ids"] as? [String],
                !chosen.isEmpty, chosen.count == Set(chosen).count,
                chosen.allSatisfy({ reviewed[$0] != nil })
            else {
                replyHandler(nil, "Review the Herdr tidy plan first.")
                return
            }
            ids = chosen
            let alert = NSAlert()
            alert.alertStyle = .warning
            alert.messageText = "Close \(ids.count) Herdr session\(ids.count == 1 ? "" : "s")?"
            alert.informativeText =
                "This runs herd tidy --apply on these terminals only.\n\n"
                + ids.compactMap { reviewed[$0] }.joined(separator: "\n")
            alert.addButton(withTitle: "Cancel")
            let confirm = alert.addButton(withTitle: "Close sessions")
            if #available(macOS 11.0, *) { confirm.hasDestructiveAction = true }
            guard alert.runModal() == .alertSecondButtonReturn else {
                replyHandler(["cancelled": true], nil)
                return
            }
            applying = true
            reviewed.removeAll()
        }
        let args = [folder.appendingPathComponent("bridge.py").path, backend, action] + ids
        let executable = URL(fileURLWithPath: python)
        DispatchQueue.global(qos: .userInitiated).async {
            let task = Process()
            task.executableURL = executable
            task.arguments = args
            let pipe = Pipe()
            task.standardOutput = pipe
            task.standardInput = FileHandle.nullDevice
            do {
                try task.run()
                let data = pipe.fileHandleForReading.readDataToEndOfFile()
                task.waitUntilExit()
                DispatchQueue.main.async {
                    if action == "apply" { self.applying = false }
                    guard
                        let result = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
                    else {
                        replyHandler(nil, "Session bridge failed. Refresh the map before retrying.")
                        return
                    }
                    if backend == "herdr", action == "plan" { self.remember(result) }
                    replyHandler(result, nil)
                }
            } catch {
                DispatchQueue.main.async {
                    if action == "apply" { self.applying = false }
                    replyHandler(nil, error.localizedDescription)
                }
            }
        }
    }

    func remember(_ result: [String: Any]) {
        reviewed.removeAll()
        guard let issues = result["issues"] as? [String], issues.isEmpty,
            let rows = result["sessions"] as? [[String: Any]],
            let ids = result["close"] as? [String]
        else { return }
        for row in rows {
            guard let id = row["id"] as? String, ids.contains(id),
                let tab = row["title"] as? String, let space = row["space"] as? String,
                let address = row["address"] as? String
            else { continue }
            reviewed[id] = "\(space) / \(tab)  (\(address))"
        }
    }
}

ProcessInfo.processInfo.processName = "Salvo"
let application = NSApplication.shared
let delegate = Orbit()
application.delegate = delegate
application.setActivationPolicy(.regular)
application.run()
