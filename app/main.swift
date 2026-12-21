// Auspex.app — application native : fenêtre WebKit autour de l'interface locale,
// températures et mémoire dans la barre des menus, serveur Python géré par l'app.
import Cocoa
import WebKit
import UniformTypeIdentifiers
import ServiceManagement
import UserNotifications
import LocalAuthentication
import CryptoKit

/// Texte dans la langue choisie (Réglages → Langue ; « auto » suit macOS). Effet complet au prochain lancement.
func L(_ fr: String, _ en: String) -> String {
    let pref = UserDefaults.standard.string(forKey: "lang") ?? "auto"
    let lang = pref == "auto" ? (Locale.preferredLanguages.first ?? "fr") : pref
    return lang.hasPrefix("fr") ? fr : en
}

let serverURL = URL(string: "http://127.0.0.1:8765")!
// Code du serveur : embarqué dans l'app (version distribuée), sinon ~/Applications/Auspex (développement).
let embeddedDir = Bundle.main.resourceURL!.appendingPathComponent("Auspex")
let isEmbedded = FileManager.default.fileExists(atPath: embeddedDir.appendingPathComponent("server.py").path)
let codeDir = isEmbedded ? embeddedDir
    : FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications/Auspex")
// Journaux : ~/Library/Logs/Auspex pour la version distribuée (l'app reste en lecture seule).
let logsDir = isEmbedded
    ? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/Auspex")
    : codeDir.appendingPathComponent("logs")

// Jeton d'accès tiré à chaque lancement : donné au serveur par variable d'environnement et à la page
// par un script injecté. Il ne circule jamais en clair sur le réseau local.
let accessToken: String = {
    var bytes = [UInt8](repeating: 0, count: 32)
    _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
    return Data(bytes).base64EncodedString()
        .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "=", with: "")
}()

func authed(_ url: URL) -> URLRequest {
    var r = URLRequest(url: url)
    r.setValue(accessToken, forHTTPHeaderField: "X-Auspex-Token")
    r.timeoutInterval = 2
    return r
}

/// Clé de signature des actions sensibles : tirée à chaque lancement, connue de l'app et de son serveur seulement.
let actionKey: String = {
    var b = [UInt8](repeating: 0, count: 32)
    guard SecRandomCopyBytes(kSecRandomDefault, b.count, &b) == errSecSuccess else { fatalError("aléa indisponible") }
    return b.map { String(format: "%02x", $0) }.joined()
}()

/// « horodatage.nonce.HMAC » sur le chemin et le corps exacts de la demande (vérifié par authz.py).
func signAction(path: String, body: String) -> String {
    let ts = String(Int(Date().timeIntervalSince1970))
    let nonce = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    let digest = SHA256.hash(data: Data(body.utf8)).map { String(format: "%02x", $0) }.joined()
    let mac = HMAC<SHA256>.authenticationCode(for: Data([ts, nonce, path, digest].joined(separator: "\n").utf8),
                                              using: SymmetricKey(data: Data(actionKey.utf8)))
    return "\(ts).\(nonce)." + mac.map { String(format: "%02x", $0) }.joined()
}

final class AuthBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var app: AppDelegate?
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let app = app, let req = m.body as? [String: String], let path = req["path"], let body = req["body"]
        else { return replyHandler(false, nil) }
        let reason = String((req["reason"] ?? "confirmer cette action").prefix(140))
        app.confirmAction(reason) { ok in replyHandler(ok ? signAction(path: path, body: body) : false, nil) }
    }
}

/// Réglages gérés par l'app (pas par le serveur) : Touch ID, notifications, ouverture de session, thème de la fenêtre.
/// La page envoie ["get"] ou ["set", clé, valeur] et reçoit l'état complet en réponse.
final class PrefsBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var app: AppDelegate?
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let app = app, let a = m.body as? [Any], let op = a.first as? String else { return replyHandler(nil, "requête invalide") }
        if op == "checkUpdate" {
            app.checkForUpdates(manual: true); replyHandler(app.prefsState(), nil)
        } else if op == "set", a.count == 3, let key = a[1] as? String {
            app.setPref(key, a[2]) { replyHandler(app.prefsState(), nil) }
        } else if op == "exportTheme", a.count == 3, let json = a[1] as? String, let name = a[2] as? String, json.utf8.count <= 16_384 {
            // Thème : fichier JSON choisi par l'utilisateur dans la fenêtre d'enregistrement de macOS.
            let panel = NSSavePanel()
            panel.allowedContentTypes = [.json]
            panel.nameFieldStringValue = String(name.prefix(60)).replacingOccurrences(of: "/", with: "-") + ".json"
            panel.message = L("Enregistrer le thème Auspex", "Save the Auspex theme")
            panel.begin { r in
                guard r == .OK, let url = panel.url else { return replyHandler(false, nil) }
                do { try json.write(to: url, atomically: true, encoding: .utf8); replyHandler(true, nil) }
                catch { replyHandler(false, nil) }
            }
        } else if op == "importTheme" {
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.json]
            panel.allowsMultipleSelection = false
            panel.canChooseDirectories = false
            panel.message = L("Choisis un thème Auspex (.json)", "Choose an Auspex theme (.json)")
            panel.begin { r in
                guard r == .OK, let url = panel.url,
                      let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize, size <= 65_536,
                      let text = try? String(contentsOf: url, encoding: .utf8) else { return replyHandler(nil, nil) }
                replyHandler(text, nil)   // la page vérifie chaque valeur avant de l'appliquer
            }
        } else {
            replyHandler(app.prefsState(), nil)
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, NSWindowDelegate, UNUserNotificationCenterDelegate, WKNavigationDelegate {
    var window: NSWindow?
    var webView: WKWebView?
    var server: Process?
    var quitting = false
    var restarts: [Date] = []
    var statusItem: NSStatusItem!
    var lastStatus = Date.distantPast
    var timer: Timer?
    var infoItems: [NSMenuItem] = []
    var loginItem: NSMenuItem!
    var notifItem: NSMenuItem!
    // Alertes : une notification seulement si l'alerte dure (3 relevés de suite, ~6 s),
    // puis pas plus d'une par sujet et par niveau toutes les 15 minutes.
    var alertSeen: [String: Int] = [:]
    var alertSent: [String: Date] = [:]
    // Verrou Touch ID : à l'ouverture de la fenêtre et avant chaque action qui modifie le Mac.
    var lockItem: NSMenuItem!
    var unlocked = false
    var lastActionAuth = Date.distantPast
    let authBridge = AuthBridge()
    let prefsBridge = PrefsBridge()
    var lockOn: Bool {
        get { UserDefaults.standard.object(forKey: "touchid") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "touchid") }
    }
    var notifyOn: Bool {
        get { UserDefaults.standard.object(forKey: "notify") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "notify") }
    }

    // MARK: démarrage
    /// Passage de SysMon à Auspex (une seule fois) : réglages de l'app, journaux et rapports reprennent leur place.
    func migrateFromSysMon() {
        let d = UserDefaults.standard
        guard !d.bool(forKey: "migratedFromSysMon") else { return }
        if let old = UserDefaults(suiteName: "local.sysmon.app") {
            for k in ["touchid", "notify", "theme", "zoom"] where d.object(forKey: k) == nil {
                if let v = old.object(forKey: k) { d.set(v, forKey: k) }
            }
            if d.object(forKey: "NSWindow Frame AuspexMain") == nil, let f = old.object(forKey: "NSWindow Frame SysMonMain") {
                d.set(f, forKey: "NSWindow Frame AuspexMain")
            }
        }
        let fm = FileManager.default, home = fm.homeDirectoryForCurrentUser
        for (from, to) in [("Library/Logs/SysMon", "Library/Logs/Auspex"), ("Documents/SysMon", "Documents/Auspex")] {
            let a = home.appendingPathComponent(from), b = home.appendingPathComponent(to)
            if fm.fileExists(atPath: a.path) && !fm.fileExists(atPath: b.path) { try? fm.moveItem(at: a, to: b) }
        }
        d.set(true, forKey: "migratedFromSysMon")
    }

    func applicationDidFinishLaunching(_ note: Notification) {
        migrateFromSysMon()
        authBridge.app = self
        prefsBridge.app = self
        applyTheme()
        // Écran verrouillé ou Mac en veille : Auspex se reverrouille et ferme sa fenêtre.
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(relock),
                                                            name: NSNotification.Name("com.apple.screenIsLocked"), object: nil)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(relock),
                                                          name: NSWorkspace.willSleepNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(systemLookChanged(_:)),
                                               name: NSColor.systemColorsDidChangeNotification, object: nil)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(systemLookChanged(_:)),
                                                          name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
        buildMainMenu()
        buildStatusItem()
        let nc = UNUserNotificationCenter.current()
        nc.delegate = self
        if notifyOn { nc.requestAuthorization(options: [.alert, .sound]) { _, _ in } }
        ensureServer { ok in
            if ok { self.showWindow() } else { self.fail("Le serveur Auspex n'a pas démarré. Détails dans \(logsDir.path)/server.log") }
        }
        // Icône : toutes les 2 s fenêtre ouverte, toutes les 10 s sinon (Auspex se fait oublier quand on ne le regarde pas).
        timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in
            if self.window == nil && Date().timeIntervalSince(self.lastStatus) < 9.5 { return }
            self.lastStatus = Date()
            self.refreshStatus()
        }
        timer?.tolerance = 1
        if CommandLine.arguments.contains("--enable-login") { setLogin(true) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { self.writeDiagnostics() }
        scheduleUpdateCheck()
    }

    // Petit rapport (logs/app-status.json) pour vérifier sans regarder l'écran que l'icône
    // de la barre des menus est bien affichée et que l'ouverture de session est active.
    func writeDiagnostics() {
        let b = statusItem.button
        let win = b?.window
        let st = SMAppService.mainApp.status
        let info: [String: Any] = [
            "status_item_visible": statusItem.isVisible,
            "button_title": b?.title ?? "",
            "button_on_screen": win.map { $0.occlusionState.contains(.visible) } ?? false,
            "button_frame": win.map { NSStringFromRect($0.frame) } ?? "",
            "login_item": st == .enabled ? "enabled" : st == .requiresApproval ? "requiresApproval" : st == .notRegistered ? "notRegistered" : "notFound",
            "date": ISO8601DateFormatter().string(from: Date()),
        ]
        if let d = try? JSONSerialization.data(withJSONObject: info, options: [.prettyPrinted, .sortedKeys]) {
            try? d.write(to: logsDir.appendingPathComponent("app-status.json"))
        }
    }

    func ping(_ done: @escaping (Bool) -> Void) {
        var req = URLRequest(url: serverURL.appendingPathComponent("api/ping"))
        req.timeoutInterval = 1
        URLSession.shared.dataTask(with: req) { _, resp, _ in
            DispatchQueue.main.async { done((resp as? HTTPURLResponse)?.statusCode == 200) }
        }.resume()
    }

    /// Défi-réponse : le serveur prouve qu'il connaît le jeton (HMAC-SHA256 d'un nombre tiré au hasard),
    /// sans que l'app ait à le lui envoyer. Un programme étranger sur le port ne reçoit donc jamais le jeton.
    func verifyServer(_ cb: @escaping (Bool) -> Void) {
        var bytes = [UInt8](repeating: 0, count: 16)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return cb(false) }
        let nonce = bytes.map { String(format: "%02x", $0) }.joined()
        var c = URLComponents(url: serverURL.appendingPathComponent("api/hello"), resolvingAgainstBaseURL: false)!
        c.queryItems = [URLQueryItem(name: "n", value: nonce)]
        URLSession.shared.dataTask(with: c.url!) { data, _, _ in
            var ok = false
            if let d = data, let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let proof = j["proof"] as? String {
                let mac = HMAC<SHA256>.authenticationCode(for: Data(nonce.utf8), using: SymmetricKey(data: Data(accessToken.utf8)))
                let want = mac.map { String(format: "%02x", $0) }.joined()
                ok = want.count == proof.count && zip(want.utf8, proof.utf8).reduce(0) { $0 | ($1.0 ^ $1.1) } == 0
            }
            DispatchQueue.main.async { cb(ok) }
        }.resume()
    }

    func ensureServer(_ done: @escaping (Bool) -> Void) {
        ping { up in
            if up {
                // Quelque chose répond déjà sur le port : on vérifie qu'il connaît notre jeton AVANT de le lui envoyer.
                self.verifyServer { ok in
                    if ok { return done(true) }
                    self.fail("Un autre programme occupe déjà le port 8765 (un Auspex lancé depuis le Terminal ?). Arrête-le puis rouvre l'app.")
                }
                return
            }
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
            p.arguments = ["-I", "-B", codeDir.appendingPathComponent("server.py").path, "--log", logsDir.path, "--no-browser"]
            p.currentDirectoryURL = codeDir
            var env = ProcessInfo.processInfo.environment
            env.removeValue(forKey: "AUSPEX_TOKEN")   // jamais dans l'environnement : « ps » le montrerait
            env["AUSPEX_APP"] = "1"
            env["PATH"] = "/usr/bin:/bin:/usr/sbin:/sbin"
            p.environment = env
            let logs = logsDir
            try? FileManager.default.createDirectory(at: logs, withIntermediateDirectories: true)
            let logURL = logs.appendingPathComponent("server.log")
            FileManager.default.createFile(atPath: logURL.path, contents: nil)
            if let h = try? FileHandle(forWritingTo: logURL) { p.standardOutput = h; p.standardError = h }
            // Si le serveur s'arrête tout seul (plantage), on le relance : au plus 5 fois en 5 minutes.
            p.terminationHandler = { [weak self] _ in DispatchQueue.main.async { self?.serverDied() } }
            let stdin = Pipe()
            p.standardInput = stdin
            do { try p.run() } catch { return done(false) }
            try? stdin.fileHandleForWriting.write(contentsOf: Data("\(accessToken)\n\(actionKey)\n".utf8))
            try? stdin.fileHandleForWriting.close()
            self.server = p
            var tries = 0
            func wait() {
                self.ping { up in
                    if up {
                        // le port a pu être pris par un autre programme entre-temps : même vérification
                        return self.verifyServer { ok in
                            if ok { return done(true) }
                            self.fail("Un autre programme occupe déjà le port 8765. Arrête-le puis rouvre l'app.")
                        }
                    }
                    tries += 1
                    if tries > 40 || !p.isRunning { return done(false) }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: wait)
                }
            }
            wait()
        }
    }

    // MARK: fenêtre
    @objc func relock() {
        guard lockOn else { return }
        unlocked = false
        lastActionAuth = .distantPast
        window?.close()
    }

    /// Touch ID (ou mot de passe de session si Touch ID est indisponible). Réponse sur le fil principal.
    func authenticate(_ reason: String, _ done: @escaping (Bool) -> Void) {
        let ctx = LAContext()
        ctx.localizedCancelTitle = L("Annuler", "Cancel")
        var err: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else {
            // Aucun moyen d'authentification configuré sur ce Mac : on ne bloque pas l'utilisateur.
            return done(true)
        }
        NSApp.activate(ignoringOtherApps: true)
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in
            DispatchQueue.main.async { done(ok) }
        }
    }

    /// Action sensible demandée par la page : une confirmation vaut 30 secondes.
    func confirmAction(_ reason: String, _ done: @escaping (Bool) -> Void) {
        guard lockOn else { return done(true) }
        if Date().timeIntervalSince(lastActionAuth) < 30 { return done(true) }
        authenticate(reason) { ok in
            if ok { self.lastActionAuth = Date() }
            done(ok)
        }
    }

    func showWindow() {
        if let w = window { w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); return }
        if lockOn && !unlocked {
            authenticate(L("ouvrir Auspex", "open Auspex")) { ok in
                guard ok else { return }
                self.unlocked = true
                self.showWindow()
            }
            return
        }
        let cfg = WKWebViewConfiguration()
        cfg.applicationNameForUserAgent = "AuspexApp"
        cfg.userContentController.add(self, name: "auspex")
        cfg.userContentController.addScriptMessageHandler(authBridge, contentWorld: .page, name: "auspexAuth")
        cfg.userContentController.addScriptMessageHandler(prefsBridge, contentWorld: .page, name: "auspexPrefs")
        cfg.userContentController.addUserScript(WKUserScript(
            source: "Object.defineProperty(window, '__AUSPEX_TOKEN__', {value: '\(accessToken)', writable: false});",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        cfg.userContentController.addUserScript(WKUserScript(
            source: "window.__AUSPEX_SYS__ = \(sysJSON());", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.setValue(false, forKey: "drawsBackground")
        wv.navigationDelegate = self
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1400, height: 880),
                         styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                         backing: .buffered, defer: false)
        w.title = "Auspex"
        w.titlebarAppearsTransparent = true
        w.minSize = NSSize(width: 900, height: 600)
        let fx = NSVisualEffectView()
        fx.material = .sidebar
        fx.blendingMode = .behindWindow
        fx.state = .followsWindowActiveState
        visualEffect = fx
        wv.autoresizingMask = [.width, .height]
        fx.addSubview(wv)
        w.contentView = fx
        wv.frame = fx.bounds
        wv.pageZoom = UserDefaults.standard.object(forKey: "zoom") as? Double ?? 1.0
        w.center()
        w.setFrameAutosaveName("AuspexMain")
        w.isReleasedWhenClosed = false
        w.delegate = self
        wv.load(URLRequest(url: serverURL))
        window = w; webView = wv
        w.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    // MARK: apparence de macOS transmise à la page (6.0)
    // Couleur d'accent choisie dans Réglages Système (en clair et en sombre) et « Réduire la transparence ».
    weak var visualEffect: NSVisualEffectView?
    func accentHex(_ name: NSAppearance.Name) -> String {
        var out = "#007AFF"
        NSAppearance(named: name)?.performAsCurrentDrawingAppearance {
            if let c = NSColor.controlAccentColor.usingColorSpace(.sRGB) {
                out = String(format: "#%02X%02X%02X", Int((c.redComponent * 255).rounded()),
                             Int((c.greenComponent * 255).rounded()), Int((c.blueComponent * 255).rounded()))
            }
        }
        return out
    }
    func sysJSON() -> String {
        let reduce = NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency
        return "{\"accent\":\"\(accentHex(.aqua))\",\"accentDark\":\"\(accentHex(.darkAqua))\",\"reduceTransparency\":\(reduce ? "true" : "false")}"
    }
    @objc func systemLookChanged(_ note: Notification) {
        visualEffect?.state = NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency ? .inactive : .followsWindowActiveState
        webView?.evaluateJavaScript("window.auspexSys && window.auspexSys(\(sysJSON()))", completionHandler: nil)
    }

    // Fenêtre fermée : on libère complètement la page (0 % de CPU pour WebKit) ;
    // elle est recréée, avec son historique, à la prochaine ouverture.
    func windowWillClose(_ note: Notification) {
        guard let w = note.object as? NSWindow, w === window else { return }
        webView?.stopLoading()
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "auspex")
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "auspexAuth", contentWorld: .page)
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "auspexPrefs", contentWorld: .page)
        if lockOn { unlocked = false; lastActionAuth = .distantPast }   // fenêtre fermée = reverrouillée
        w.contentView = nil
        webView = nil
        DispatchQueue.main.async { self.window = nil }
    }

    /// Rapport de maintenance : la page a préparé sa version imprimable (CSS @media print) ;
    /// on l'enregistre directement en PDF A4 dans Documents/Auspex, sans fenêtre d'impression.
    func savePDF() {
        guard let wv = webView, let w = window else { return }
        let dir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Documents/Auspex")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd-HHmm"
        let url = dir.appendingPathComponent("Rapport-Auspex-\(f.string(from: Date())).pdf")
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo
        info.paperSize = NSSize(width: 595.28, height: 841.89)   // A4
        info.topMargin = 0; info.bottomMargin = 0; info.leftMargin = 0; info.rightMargin = 0
        info.horizontalPagination = .fit
        info.verticalPagination = .automatic
        info.jobDisposition = .save
        info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = url
        let op = wv.printOperation(with: info)
        op.showsPrintPanel = false
        op.showsProgressPanel = false
        op.view?.frame = wv.bounds
        pendingPDF = url
        op.runModal(for: w, delegate: self, didRun: #selector(printDone(_:success:contextInfo:)), contextInfo: nil)
    }
    var pendingPDF: URL?
    @objc func printDone(_ op: NSPrintOperation, success: Bool, contextInfo: UnsafeMutableRawPointer?) {
        // AppKit rappelle ici depuis un fil secondaire : WebKit exige le fil principal (sinon plantage).
        DispatchQueue.main.async { self.pdfFinished(success) }
    }
    func pdfFinished(_ success: Bool) {
        let ok = success && pendingPDF.map { FileManager.default.fileExists(atPath: $0.path) } == true
        let name = pendingPDF?.lastPathComponent ?? ""
        let js = "window.auspexPdfDone && window.auspexPdfDone(\(ok ? "true" : "false"), \(String(reflecting: name)))"
        webView?.evaluateJavaScript(js, completionHandler: nil)
        if ok, let u = pendingPDF { NSWorkspace.shared.activateFileViewerSelecting([u]) }
        pendingPDF = nil
    }

    // La fenêtre n'affiche QUE l'interface locale (sinon une page extérieure recevrait le jeton) :
    // tout autre lien s'ouvre dans le navigateur.
    func webView(_ wv: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = action.request.url else { return decisionHandler(.cancel) }
        if u.scheme == "http", u.host == "127.0.0.1", u.port == 8765 { return decisionHandler(.allow) }
        if u.scheme == "about" { return decisionHandler(.allow) }
        if action.navigationType == .linkActivated, ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
        decisionHandler(.cancel)
    }

    func userContentController(_ c: WKUserContentController, didReceive msg: WKScriptMessage) {
        if (msg.body as? String) == "quit" { NSApp.terminate(nil) }
        if (msg.body as? String) == "pdf" { savePDF() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows: Bool) -> Bool { showWindow(); return true }

    func serverDied() {
        guard !quitting else { return }
        restarts = restarts.filter { Date().timeIntervalSince($0) < 300 }
        guard restarts.count < 5 else { return }   // plante en boucle : on laisse l'interface afficher « serveur arrêté »
        restarts.append(Date())
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            self?.ensureServer { _ in }
        }
    }

    func applicationWillTerminate(_ note: Notification) {
        quitting = true
        timer?.invalidate()
        if let p = server, p.isRunning { p.terminate(); p.waitUntilExit() }   // arrête aussi macmon
    }

    // MARK: barre des menus
    func buildStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        statusItem.button?.image = NSImage(systemSymbolName: "cpu", accessibilityDescription: "Auspex")
        statusItem.button?.imagePosition = .imageLeading
        statusItem.button?.title = " …"
        let menu = NSMenu()
        menu.addItem(withTitle: L("Ouvrir Auspex", "Open Auspex"), action: #selector(openWindow), keyEquivalent: "o")
        menu.addItem(.separator())
        for _ in 0..<6 { let it = NSMenuItem(title: "—", action: nil, keyEquivalent: ""); it.isEnabled = false; infoItems.append(it); menu.addItem(it) }
        menu.addItem(.separator())
        loginItem = NSMenuItem(title: L("Ouvrir à l'ouverture de session", "Open at login"), action: #selector(toggleLogin), keyEquivalent: "")
        menu.addItem(loginItem)
        notifItem = NSMenuItem(title: L("Me prévenir en cas d'alerte", "Notify me of alerts"), action: #selector(toggleNotify), keyEquivalent: "")
        notifItem.state = notifyOn ? .on : .off
        menu.addItem(notifItem)
        lockItem = NSMenuItem(title: L("Verrouiller avec Touch ID", "Lock with Touch ID"), action: #selector(toggleLock), keyEquivalent: "")
        lockItem.state = lockOn ? .on : .off
        menu.addItem(lockItem)
        menu.addItem(withTitle: L("Ouvrir le journal (CSV)", "Open the log (CSV)"), action: #selector(revealLogs), keyEquivalent: "")
        menu.addItem(withTitle: L("Afficher le dossier d'Auspex", "Show the Auspex folder"), action: #selector(revealFolder), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quitter Auspex", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        statusItem.menu = menu
        updateLoginItem()
    }

    func buildMainMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: L("Réglages…", "Settings…"), action: #selector(openSettings), keyEquivalent: ",")
        appMenu.addItem(withTitle: L("Rechercher une mise à jour…", "Check for Updates…"), action: #selector(checkForUpdatesManually), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: L("Masquer Auspex", "Hide Auspex"), action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quitter Auspex", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        let editItem = NSMenuItem(); main.addItem(editItem)
        let edit = NSMenu(title: L("Édition", "Edit"))
        edit.addItem(withTitle: L("Copier", "Copy"), action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: L("Coller", "Paste"), action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: L("Tout sélectionner", "Select All"), action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        let viewItem = NSMenuItem(); main.addItem(viewItem)
        let view = NSMenu(title: L("Présentation", "View"))
        view.addItem(withTitle: L("Recharger", "Reload"), action: #selector(reload), keyEquivalent: "r")
        view.addItem(withTitle: L("Fermer la fenêtre", "Close Window"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        viewItem.submenu = view
        NSApp.mainMenu = main
    }

    @objc func openWindow() { showWindow() }
    @objc func reload() { webView?.reload() }
    @objc func revealFolder() { NSWorkspace.shared.activateFileViewerSelecting([codeDir]) }
    @objc func revealLogs() {
        let logs = logsDir
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"
        let today = logs.appendingPathComponent("auspex_\(f.string(from: Date())).csv")
        NSWorkspace.shared.activateFileViewerSelecting([FileManager.default.fileExists(atPath: today.path) ? today : logs])
    }
    @objc func toggleLock() {
        if lockOn {
            // Retirer le verrou demande d'abord de prouver qui on est.
            authenticate(L("désactiver le verrouillage d'Auspex", "turn off the Auspex lock")) { ok in
                guard ok else { return }
                self.lockOn = false
                self.lockItem.state = .off
            }
        } else {
            lockOn = true
            lockItem.state = .on
        }
    }

    @objc func toggleNotify() {
        notifyOn.toggle()
        notifItem.state = notifyOn ? .on : .off
        if notifyOn { UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in } }
    }

    func notifyAlerts(_ alerts: [[String: Any]]) {
        var current = Set<String>()
        for a in alerts {
            guard let key = a["key"] as? String, let level = a["level"] as? String, let msg = a["msg"] as? String else { continue }
            let id = key + "/" + level
            current.insert(id)
            alertSeen[id, default: 0] += 1
            guard notifyOn, alertSeen[id]! >= 3 else { continue }
            if let last = alertSent[id], Date().timeIntervalSince(last) < 15 * 60 { continue }
            alertSent[id] = Date()
            let c = UNMutableNotificationContent()
            c.title = level == "crit" ? L("Auspex : alerte", "Auspex: alert") : L("Auspex : attention", "Auspex: warning")
            c.body = msg
            c.sound = level == "crit" ? .default : nil
            if let v = a["view"] as? String { c.userInfo = ["view": v] }
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: c, trigger: nil))
        }
        for k in alertSeen.keys where !current.contains(k) { alertSeen[k] = 0 }
    }
    // Afficher la bannière même si Auspex est au premier plan ; un clic ouvre la fenêtre.
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) { done([.banner, .sound]) }
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        // Un clic ouvre directement la bonne page (ex. Mémoire pour une alerte de pression).
        let v = (r.notification.request.content.userInfo["view"] as? String ?? "").filter { $0.isLetter }
        let had = window != nil
        showWindow()
        if !v.isEmpty {
            DispatchQueue.main.asyncAfter(deadline: .now() + (had ? 0 : 1.5)) {
                self.webView?.evaluateJavaScript("location.hash = '#\(v)'", completionHandler: nil)
            }
        }
        done()
    }

    @objc func toggleLogin() { setLogin(SMAppService.mainApp.status != .enabled) }
    // MARK: réglages de l'app
    var theme: String {
        get { UserDefaults.standard.string(forKey: "theme") ?? "auto" }
        set { UserDefaults.standard.set(newValue, forKey: "theme") }
    }
    func applyTheme() {
        NSApp.appearance = theme == "light" ? NSAppearance(named: .aqua) : theme == "dark" ? NSAppearance(named: .darkAqua) : nil
    }
    func prefsState() -> [String: Any] {
        ["touchid": lockOn, "notify": notifyOn, "login": SMAppService.mainApp.status == .enabled, "theme": theme,
         "zoom": UserDefaults.standard.object(forKey: "zoom") as? Double ?? 1.0, "autoupdate": autoUpdate,
         "version": Updater.current(), "updatable": isEmbedded && !Updater.publicKeyB64.isEmpty]
    }
    func setPref(_ key: String, _ value: Any, _ done: @escaping () -> Void) {
        switch key {
        case "touchid":
            guard let on = value as? Bool, on != lockOn else { return done() }
            if on { lockOn = true; lockItem.state = .on; return done() }
            authenticate(L("désactiver le verrouillage d'Auspex", "turn off the Auspex lock")) { ok in
                if ok { self.lockOn = false; self.lockItem.state = .off }
                done()
            }
        case "notify":
            if let on = value as? Bool, on != notifyOn { toggleNotify() }
            done()
        case "login":
            if let on = value as? Bool { setLogin(on) }
            done()
        case "zoom":
            if let z = value as? Double, z >= 0.8, z <= 1.3 { UserDefaults.standard.set(z, forKey: "zoom"); webView?.pageZoom = z }
            done()
        case "theme":
            if let t = value as? String, ["auto", "light", "dark"].contains(t) { theme = t; applyTheme() }
            done()
        case "autoupdate":
            if let on = value as? Bool { autoUpdate = on }
            done()
        case "lang":
            if let l = value as? String, ["auto", "fr", "en"].contains(l) { UserDefaults.standard.set(l, forKey: "lang") }
            done()
        default:
            done()
        }
    }
    @objc func openSettings() {
        showWindow()
        webView?.evaluateJavaScript("location.hash = 'settings'", completionHandler: nil)
    }

    func setLogin(_ on: Bool) {
        let svc = SMAppService.mainApp
        do {
            if on { if svc.status != .enabled { try svc.register() } } else { try svc.unregister() }
        } catch {
            fail("macOS a refusé : \(error.localizedDescription). Tu peux l'ajouter à la main dans Réglages Système → Général → Ouverture.")
        }
        updateLoginItem()
        writeDiagnostics()
    }
    func updateLoginItem() {
        let st = SMAppService.mainApp.status
        loginItem.state = st == .enabled ? .on : .off
        if st == .requiresApproval { loginItem.title = L("Ouvrir à l'ouverture de session (à approuver dans Réglages)", "Open at login (approve in System Settings)") }
    }

    func refreshStatus() {
        URLSession.shared.dataTask(with: authed(serverURL.appendingPathComponent("api/now"))) { data, _, _ in
            guard let data = data, let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                DispatchQueue.main.async { self.statusItem.button?.title = " —" }; return
            }
            DispatchQueue.main.async { self.apply(j) }
        }.resume()
    }

    func apply(_ j: [String: Any]) {
        let fr = NumberFormatter(); fr.locale = Locale(identifier: "fr_FR"); fr.maximumFractionDigits = 1; fr.minimumFractionDigits = 1
        func d(_ o: Any?, _ k: String) -> [String: Any] { (o as? [String: Any])?[k] as? [String: Any] ?? [:] }
        func n(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }
        let temp = j["temp"] as? [String: Any] ?? [:], mem = j["mem"] as? [String: Any] ?? [:]
        let cpu = j["cpu"] as? [String: Any] ?? [:], disk = j["disk"] as? [String: Any] ?? [:]
        let net = j["net"] as? [String: Any] ?? [:], power = j["power"] as? [String: Any] ?? [:]
        let alerts = j["alerts"] as? [[String: Any]] ?? []
        let gib = 1_073_741_824.0
        let tC = n(temp["cpu"]), used = n(mem["used"]), total = n(mem["total"])
        var title = " "
        if let t = tC { title += "\(Int(t.rounded()))°" }
        if let u = used { title += "  \(fr.string(from: NSNumber(value: u / gib)) ?? "")Go" }
        statusItem.button?.title = title
        let crit = alerts.contains { ($0["level"] as? String) == "crit" }
        let warn = alerts.contains { ($0["level"] as? String) == "warn" }
        statusItem.button?.contentTintColor = crit ? .systemRed : (warn ? .systemOrange : nil)
        let pct = { (v: Double?) in v.map { "\(Int(($0 * 100).rounded())) %" } ?? "—" }
        let lines = [
            L("Processeur", "Processor") + " : \(pct(n(cpu["usage"])))  ·  \(tC.map { "\(Int($0.rounded())) °C" } ?? "—")",
            L("Graphique", "Graphics") + " : \(pct(n(d(j, "gpu")["usage"])))  ·  \(n(temp["gpu"]).map { "\(Int($0.rounded())) °C" } ?? "—")",
            L("Mémoire", "Memory") + " : \(used.map { fr.string(from: NSNumber(value: $0 / gib)) ?? "" } ?? "—") / \(total.map { "\(Int(($0 / gib).rounded()))" } ?? "—") Go  ·  pression \(n(mem["pressure_pct"]).map { "\(Int($0)) %" } ?? "—")",
            "SSD : \(n(disk["free"]).map { "\(Int(($0 / 1e9).rounded())) Go libres" } ?? "—")",
            "Internet : \(n(d(net, "inet")["ms"]).map { "\(Int($0.rounded())) ms" } ?? "injoignable")",
            L("Consommation", "Power") + " : \(n(power["sys"]).map { (fr.string(from: NSNumber(value: $0)) ?? "") + " W" } ?? "—")",
        ]
        for (i, l) in lines.enumerated() where i < infoItems.count { infoItems[i].title = l }
        if let a = alerts.first?["msg"] as? String { infoItems.last?.title = "⚠︎ " + a }
        notifyAlerts(alerts)
    }

    func fail(_ msg: String) {
        let a = NSAlert(); a.messageText = "Auspex"; a.informativeText = msg; a.alertStyle = .warning; a.runModal()
    }
}


// ================================================================ mises à jour depuis GitHub
// Une mise à jour n'est installée que si l'archive est signée avec la clé privée du projet
// (Ed25519). La clé publique ci-dessous est dans l'app : une archive modifiée, ou publiée par
// quelqu'un d'autre, est refusée. Clé vide = mises à jour désactivées (version de développement).
enum Updater {
    static let repo = "SupertechVargas/auspex"
    static let publicKeyB64 = "kysyho7SAQXSHTam4jkAvOLZkWSOm/03nAXUN4wVz8c="
    static let allowedHosts: Set<String> = ["github.com", "api.github.com", "objects.githubusercontent.com",
                                            "release-assets.githubusercontent.com"]

    struct Release { let version: String; let notes: String; let zip: URL; let sig: URL }

    static func current() -> String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0" }

    /// "4.0.1" > "4.0" ; ignore un éventuel « v » devant.
    static func newer(_ a: String, than b: String) -> Bool {
        let n = { (v: String) in v.trimmingCharacters(in: CharacterSet(charactersIn: "vV")).split(separator: ".").map { Int($0) ?? 0 } }
        let x = n(a), y = n(b)
        for i in 0..<max(x.count, y.count) {
            let p = i < x.count ? x[i] : 0, q = i < y.count ? y[i] : 0
            if p != q { return p > q }
        }
        return false
    }

    static func safe(_ u: URL?) -> URL? {
        guard let u = u, u.scheme == "https", let h = u.host, allowedHosts.contains(h) else { return nil }
        return u
    }

    static func request(_ url: URL) -> URLRequest {
        var r = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        r.setValue("Auspex-Updater", forHTTPHeaderField: "User-Agent")   // aucun identifiant de la machine
        r.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        return r
    }

    static func latest(_ done: @escaping (Result<Release?, Error>) -> Void) {
        guard let url = URL(string: "https://api.github.com/repos/\(repo)/releases/latest") else { return }
        URLSession.shared.dataTask(with: request(url)) { data, resp, err in
            if let err = err { return done(.failure(err)) }
            guard (resp as? HTTPURLResponse)?.statusCode == 200, let data = data,
                  let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let tag = j["tag_name"] as? String else { return done(.success(nil)) }
            let version = tag.trimmingCharacters(in: CharacterSet(charactersIn: "vV"))
            let assets = j["assets"] as? [[String: Any]] ?? []
            let find = { (name: String) in safe(URL(string: assets.first { ($0["name"] as? String) == name }?["browser_download_url"] as? String ?? "")) }
            guard newer(version, than: current()),
                  let zip = find("Auspex-\(version).zip"), let sig = find("Auspex-\(version).zip.sig") else { return done(.success(nil)) }
            let notes = String((j["body"] as? String ?? "").prefix(800))
            done(.success(Release(version: version, notes: notes, zip: zip, sig: sig)))
        }.resume()
    }

    static func download(_ url: URL, max: Int, _ done: @escaping (Data?) -> Void) {
        URLSession.shared.dataTask(with: request(url)) { data, resp, _ in
            // les redirections de GitHub doivent rester chez GitHub
            guard let data = data, data.count <= max, safe(resp?.url) != nil,
                  (resp as? HTTPURLResponse)?.statusCode == 200 else { return done(nil) }
            done(data)
        }.resume()
    }

    static func verify(_ data: Data, signature: Data) -> Bool {
        guard let raw = Data(base64Encoded: publicKeyB64),
              let key = try? Curve25519.Signing.PublicKey(rawRepresentation: raw) else { return false }
        return key.isValidSignature(signature, for: data)
    }
}

extension AppDelegate {
    var autoUpdate: Bool {
        get { UserDefaults.standard.object(forKey: "autoupdate") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "autoupdate") }
    }

    /// Au lancement : une vérification par semaine au plus, si l'option est active.
    func scheduleUpdateCheck() {
        guard autoUpdate, isEmbedded, !Updater.publicKeyB64.isEmpty else { return }
        let last = UserDefaults.standard.object(forKey: "lastUpdateCheck") as? Date ?? .distantPast
        guard Date().timeIntervalSince(last) > 7 * 86400 else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) { self.checkForUpdates(manual: false) }
    }

    @objc func checkForUpdatesManually() { checkForUpdates(manual: true) }

    func checkForUpdates(manual: Bool) {
        guard isEmbedded else {
            if manual { info(L("Version de développement : mets-la à jour avec « git pull » puis « ./build.sh ».",
                               "Development build: update it with \"git pull\" then \"./build.sh\".")) }
            return
        }
        guard !Updater.publicKeyB64.isEmpty else {
            if manual { info(L("Cette version n'a pas de clé de signature : les mises à jour automatiques sont désactivées.",
                               "This build has no signing key: automatic updates are disabled.")) }
            return
        }
        UserDefaults.standard.set(Date(), forKey: "lastUpdateCheck")
        Updater.latest { r in DispatchQueue.main.async {
            switch r {
            case .failure: if manual { self.info(L("Impossible de joindre GitHub. Réessaie plus tard.", "Couldn't reach GitHub. Try again later.")) }
            case .success(nil): if manual { self.info(L("Auspex est à jour (version \(Updater.current())).", "Auspex is up to date (version \(Updater.current())).")) }
            case .success(let rel?): self.offer(rel)
            }
        } }
    }

    func info(_ text: String) {
        let a = NSAlert(); a.messageText = "Auspex"; a.informativeText = text; a.runModal()
    }

    func offer(_ rel: Updater.Release) {
        let a = NSAlert()
        a.messageText = L("Auspex \(rel.version) est disponible", "Auspex \(rel.version) is available")
        a.informativeText = L("Tu as la version \(Updater.current()).", "You have version \(Updater.current()).")
            + (rel.notes.isEmpty ? "" : "\n\n" + rel.notes)
        a.addButton(withTitle: L("Installer", "Install"))
        a.addButton(withTitle: L("Plus tard", "Later"))
        guard a.runModal() == .alertFirstButtonReturn else { return }
        let go = { self.install(rel) }
        lockOn ? authenticate(L("installer la mise à jour d'Auspex", "install the Auspex update")) { ok in if ok { go() } } : go()
    }

    func install(_ rel: Updater.Release) {
        Updater.download(rel.sig, max: 512) { sig in
            Updater.download(rel.zip, max: 200_000_000) { zip in DispatchQueue.main.async {
                guard let sig = sig, let zip = zip else { return self.info(L("Téléchargement interrompu. Rien n'a été changé.", "Download failed. Nothing was changed.")) }
                guard Updater.verify(zip, signature: sig) else {
                    return self.info(L("La signature de la mise à jour est invalide : elle n'a pas été installée.",
                                       "The update's signature is invalid: it was not installed."))
                }
                do { try self.replaceApp(with: zip, version: rel.version) }
                catch { self.info(L("Installation impossible : \(error.localizedDescription). L'ancienne version est intacte.",
                                    "Install failed: \(error.localizedDescription). The old version is untouched.")) }
            } }
        }
    }

    func replaceApp(with zip: Data, version: String) throws {
        let fm = FileManager.default
        let tmp = fm.temporaryDirectory.appendingPathComponent("auspex-update-\(UUID().uuidString)")
        try fm.createDirectory(at: tmp, withIntermediateDirectories: true)
        let archive = tmp.appendingPathComponent("update.zip")
        try zip.write(to: archive)
        let ditto = Process()
        ditto.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
        ditto.arguments = ["-x", "-k", archive.path, tmp.appendingPathComponent("x").path]
        try ditto.run(); ditto.waitUntilExit()
        let newApp = tmp.appendingPathComponent("x/Auspex.app")
        guard ditto.terminationStatus == 0,
              let info = NSDictionary(contentsOf: newApp.appendingPathComponent("Contents/Info.plist")),
              info["CFBundleIdentifier"] as? String == Bundle.main.bundleIdentifier,
              info["CFBundleShortVersionString"] as? String == version else {
            throw NSError(domain: "Auspex", code: 1, userInfo: [NSLocalizedDescriptionKey: L("archive inattendue", "unexpected archive")])
        }
        // L'ancienne version part à la Corbeille (récupérable), la nouvelle prend sa place.
        let here = Bundle.main.bundleURL
        var trashed: NSURL?
        try fm.trashItem(at: here, resultingItemURL: &trashed)
        do { try fm.moveItem(at: newApp, to: here) }
        catch { if let t = trashed as URL? { try? fm.moveItem(at: t, to: here) }; throw error }
        let relaunch = Process()
        relaunch.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        relaunch.arguments = ["-n", here.path]
        quitting = true
        try relaunch.run()
        NSApp.terminate(nil)
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
