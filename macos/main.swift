import AppKit
import UniformTypeIdentifiers
import WebKit

private let appName = "Text Diff Studio"
private let schemeName = "tds"
private let schemeHost = "app"

// MARK: - 本地资源协议处理器（tds://app/... -> Contents/Resources/app/...）

final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    private let rootURL: URL

    private static let mimeTypes: [String: String] = [
        "html": "text/html",
        "htm": "text/html",
        "css": "text/css",
        "js": "text/javascript",
        "mjs": "text/javascript",
        "json": "application/json",
        "txt": "text/plain",
        "svg": "image/svg+xml",
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "gif": "image/gif",
        "webp": "image/webp",
        "ico": "image/x-icon",
        "woff": "font/woff",
        "woff2": "font/woff2",
        "ttf": "font/ttf",
        "otf": "font/otf",
    ]

    init(rootURL: URL) {
        self.rootURL = rootURL.standardizedFileURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let relative = path.hasPrefix("/") ? String(path.dropFirst()) : path
        let fileURL = rootURL.appendingPathComponent(relative).standardizedFileURL

        let isInsideRoot = fileURL.path == rootURL.path || fileURL.path.hasPrefix(rootURL.path + "/")
        guard isInsideRoot, let data = try? Data(contentsOf: fileURL) else {
            let response = HTTPURLResponse(
                url: url,
                statusCode: 404,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "text/plain; charset=utf-8"]
            )!
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(Data("Not Found".utf8))
            urlSchemeTask.didFinish()
            return
        }

        let ext = fileURL.pathExtension.lowercased()
        let mime = Self.mimeTypes[ext] ?? "application/octet-stream"
        let isText = mime.hasPrefix("text/") || mime == "application/json" || mime == "image/svg+xml"
        let response = URLResponse(
            url: url,
            mimeType: mime,
            expectedContentLength: data.count,
            textEncodingName: isText ? "utf-8" : nil
        )
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // 本地文件读取是同步完成的，无需中断
    }
}

// MARK: - 应用代理

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var terminationReplied = false
    private var selfTestScheduled = false
    private let isSelfTest = ProcessInfo.processInfo.environment["TDS_SELFTEST"] == "1"

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMainMenu()

        let webRoot = Bundle.main.resourceURL!.appendingPathComponent("app", isDirectory: true)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.setURLSchemeHandler(AppSchemeHandler(rootURL: webRoot), forURLScheme: schemeName)
        let controller = WKUserContentController()
        controller.add(self, name: "tds")
        config.userContentController = controller

        webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 1200, height: 800), configuration: config)
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.allowsMagnification = false

        let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let winW = min(1500, floor(visible.width * 0.94))
        let winH = min(950, floor(visible.height * 0.94))
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: winW, height: winH),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = appName
        window.minSize = NSSize(width: 820, height: 560)
        window.contentView = webView
        window.delegate = self
        window.isReleasedWhenClosed = false
        if !window.setFrameUsingName("TDSMainWindow") {
            window.center()
        }
        window.setFrameAutosaveName("TDSMainWindow")
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(webView)

        webView.load(URLRequest(url: URL(string: "\(schemeName)://\(schemeHost)/index.html")!))
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        // 退出前触发页面的 beforeunload，确保最后一次编辑已写入本地存储
        guard let webView = webView, !isSelfTest else { return .terminateNow }
        terminationReplied = false
        webView.evaluateJavaScript("window.dispatchEvent(new Event('beforeunload')); 0") { [weak self] _, _ in
            self?.replyTermination()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
            self?.replyTermination()
        }
        return .terminateLater
    }

    private func replyTermination() {
        guard !terminationReplied else { return }
        terminationReplied = true
        NSApp.reply(toApplicationShouldTerminate: true)
    }

    // MARK: 菜单

    private func buildMainMenu() {
        let mainMenu = NSMenu()

        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于 \(appName)", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "隐藏 \(appName)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = NSMenuItem(title: "隐藏其他", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(hideOthers)
        appMenu.addItem(withTitle: "全部显示", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "退出 \(appName)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let appItem = NSMenuItem()
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)

        let fileMenu = NSMenu(title: "文件")
        fileMenu.addItem(makeElementMenuItem("开始对比", id: "btn-compare", key: ""))
        fileMenu.addItem(NSMenuItem.separator())
        fileMenu.addItem(makeElementMenuItem("下载原文", id: "btn-dl-left", key: ""))
        fileMenu.addItem(makeElementMenuItem("下载目标", id: "btn-dl-right", key: ""))
        fileMenu.addItem(NSMenuItem.separator())
        fileMenu.addItem(makeElementMenuItem("复制报告", id: "btn-copy-report", key: ""))
        fileMenu.addItem(makeElementMenuItem("下载报告", id: "btn-dl-report", key: ""))
        let fileItem = NSMenuItem()
        fileItem.submenu = fileMenu
        mainMenu.addItem(fileItem)

        // 编辑菜单：WKWebView 的撤销/复制/粘贴/全选依赖标准 responder 动作
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = NSMenuItem(title: "重做", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(redo)
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenu.addItem(makeElementMenuItem("查找", id: "btn-search", key: "f"))
        let editItem = NSMenuItem()
        editItem.submenu = editMenu
        mainMenu.addItem(editItem)

        let viewMenu = NSMenu(title: "显示")
        let reload = NSMenuItem(title: "重新载入", action: #selector(reloadPage), keyEquivalent: "r")
        reload.target = self
        viewMenu.addItem(reload)
        let fullScreen = NSMenuItem(title: "切换全屏", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.control, .command]
        viewMenu.addItem(fullScreen)
        let viewItem = NSMenuItem()
        viewItem.submenu = viewMenu
        mainMenu.addItem(viewItem)

        let windowMenu = NSMenu(title: "窗口")
        windowMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        let windowItem = NSMenuItem()
        windowItem.submenu = windowMenu
        mainMenu.addItem(windowItem)
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = mainMenu
    }

    private func makeElementMenuItem(_ title: String, id: String, key: String) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: #selector(clickElement(_:)), keyEquivalent: key)
        item.target = self
        item.representedObject = id
        return item
    }

    @objc private func clickElement(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        webView.evaluateJavaScript("(function(){ var el = document.getElementById('\(id)'); if (el) el.click(); })()", completionHandler: nil)
    }

    @objc private func reloadPage() {
        webView.reload()
    }

    // MARK: JS -> 原生 桥接

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "tds", let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        switch action {
        case "save":
            saveFile(filename: body["filename"] as? String ?? "未命名.txt", base64: body["base64"] as? String ?? "")
        default:
            break
        }
    }

    private func saveFile(filename: String, base64: String) {
        guard let data = Data(base64Encoded: base64) else { return }

        // 自动化测试用：设置 TDS_SELFTEST_SAVE_DIR 时跳过保存面板直接落盘
        if let dir = ProcessInfo.processInfo.environment["TDS_SELFTEST_SAVE_DIR"], !dir.isEmpty {
            let url = URL(fileURLWithPath: dir).appendingPathComponent(filename)
            try? data.write(to: url, options: .atomic)
            return
        }

        let panel = NSSavePanel()
        panel.title = "保存"
        panel.nameFieldStringValue = filename
        panel.canCreateDirectories = true
        let ext = (filename as NSString).pathExtension
        if !ext.isEmpty, let type = UTType(filenameExtension: ext) {
            panel.allowedContentTypes = [type]
        }
        panel.beginSheetModal(for: window) { [weak self] response in
            guard response == .OK, let url = panel.url else { return }
            do {
                try data.write(to: url, options: .atomic)
            } catch {
                let alert = NSAlert(error: error)
                if let window = self?.window {
                    alert.beginSheetModal(for: window, completionHandler: nil)
                }
            }
        }
    }

    // MARK: WKUIDelegate

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "好")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        let parts = message.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        alert.messageText = parts.first ?? message
        if parts.count > 1 { alert.informativeText = parts[1] }
        alert.addButton(withTitle: "确定")
        let cancel = alert.addButton(withTitle: "取消")
        cancel.keyEquivalent = "\u{1b}"
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn)
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.allowedContentTypes = [.plainText, .text, .data]
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    // MARK: WKNavigationDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        if url.scheme == schemeName {
            if navigationAction.navigationType == .linkActivated && url.path != "/index.html" {
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
            return
        }
        if navigationAction.navigationType == .linkActivated, let scheme = url.scheme, ["http", "https", "mailto"].contains(scheme) {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(url.scheme == "about" ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        scheduleSelfTestIfNeeded()
    }

    // MARK: 自动化自检钩子（仅在设置 TDS_SELFTEST=1 时启用）

    private func scheduleSelfTestIfNeeded() {
        guard isSelfTest, !selfTestScheduled else { return }
        selfTestScheduled = true
        guard let path = ProcessInfo.processInfo.environment["TDS_SELFTEST_SCRIPT"],
              let script = try? String(contentsOfFile: path, encoding: .utf8) else {
            print("TDS_SELFTEST_ERROR missing script")
            fflush(stdout)
            NSApp.terminate(nil)
            return
        }
        let delay = Double(ProcessInfo.processInfo.environment["TDS_SELFTEST_DELAY"] ?? "") ?? 4.0
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            guard let self = self else { return }
            self.webView.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
                switch result {
                case .success(let value):
                    if let data = try? JSONSerialization.data(withJSONObject: ["ok": value], options: [.fragmentsAllowed]),
                       let text = String(data: data, encoding: .utf8) {
                        print("TDS_SELFTEST_RESULT " + text)
                    } else {
                        print("TDS_SELFTEST_RESULT null")
                    }
                case .failure(let error):
                    print("TDS_SELFTEST_ERROR " + error.localizedDescription)
                }
                fflush(stdout)
                NSApp.terminate(nil)
            }
        }
    }
}

// MARK: - 入口

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
