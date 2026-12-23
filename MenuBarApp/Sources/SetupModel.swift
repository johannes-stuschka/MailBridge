import AppKit
import Foundation
import ServiceManagement

enum CheckState: Sendable {
    case ok, warning, error, unknown
}

struct Check: Sendable {
    var state: CheckState
    var text: String
}

struct InstalledExtension {
    let version: String
    let folder: URL
}

/// Eingaben beim Einrichten eines IMAP-Kontos. Liegt im Modell, damit nichts verloren geht, wenn das Fenster zugeht,
/// etwa um im Browser ein App-Passwort zu holen.
struct AccountForm {
    var candidates: [ImapAccount] = []
    var account = ImapAccount()
    var password = ""
    var showsServers = false
    /// Kennung des bearbeiteten Kontos, nil bei einem neuen
    var original: String?
}

/// Zustand und Aktionen der Menüleisten-App.
@MainActor
final class SetupModel: ObservableObject {
    @Published var mailCheck = Check(state: .unknown, text: "Not tested yet")
    @Published var busy = false
    @Published var message: String?
    @Published var launchAtLogin = false

    @Published private(set) var installedExtension: InstalledExtension?
    @Published private(set) var claudeInstalled = false
    /// Version der alten Erweiterung (vor der Umbenennung), falls sie noch installiert ist
    @Published private(set) var legacyVersion: String?
    @Published private(set) var update: Updater.Release?
    /// Meldung zu Prüfung und Update. Steht oben beim Knopf, alles andere (message) unten im Fenster.
    @Published private(set) var updateNote: String?
    /// Installierte weitere KI-Programme und ob MailBridge dort eingetragen ist
    @Published private(set) var otherClients: [(client: AIClient, configured: Bool)] = []

    @Published private(set) var imapAccounts: [ImapAccount] = []
    @Published var showsAccountForm = false
    @Published var form = AccountForm()

    let bundledVersion: String

    init() {
        bundledVersion = Self.readBundledVersion() ?? "?"
        launchAtLogin = SMAppService.mainApp.status == .enabled
        refresh()
        // Andere Programme starten die Kopie: nach einem App-Update mitziehen oder wiederherstellen
        if FileManager.default.fileExists(atPath: Paths.serverCopy.path) || otherClients.contains(where: { $0.configured }) {
            try? Self.copyServer()
        }
        Task { [weak self] in
            while let self {
                // Fehler (offline, GitHub-Limit) still übergehen, der nächste Versuch kommt von selbst
                if let found = try? await Updater.check(current: self.bundledVersion) { self.update = found }
                try? await Task.sleep(nanoseconds: 24 * 3600 * 1_000_000_000)
            }
        }
    }

    // MARK: - Update

    func checkForUpdates() {
        busy = true
        updateNote = "Checking for updates…"
        Task {
            do {
                update = try await Updater.check(current: bundledVersion)
                updateNote = update == nil ? "Version \(bundledVersion) is up to date" : nil
            } catch {
                updateNote = "Could not check for updates: \(error.localizedDescription)"
            }
            busy = false
        }
    }

    func installUpdate() {
        guard let update else { return }
        busy = true
        updateNote = "Downloading version \(update.version)…"
        let app = Bundle.main.bundleURL
        Task {
            do {
                try await Updater.install(update, over: app)
                try Updater.relaunch(app)
                NSApplication.shared.terminate(nil)
            } catch {
                busy = false
                updateNote = "Update failed: \(error.localizedDescription)"
            }
        }
    }

    // MARK: - Anzeige

    func clearMessages() {
        message = nil
        updateNote = nil
    }

    var isReady: Bool { extensionCurrent || otherClients.contains { $0.configured } }

    var extensionCurrent: Bool {
        installedExtension.map { Version.compare($0.version, bundledVersion) >= 0 } ?? false
    }

    // MARK: - Status

    func refresh() {
        otherClients = AIClient.all.filter { c in
            c.executable != nil || c.bundleIDs.contains { NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0) != nil }
        }.map { ($0, $0.isConfigured()) }
        do { imapAccounts = try AccountStore.load() } catch { message = "The saved IMAP accounts could not be read: \(error.localizedDescription)" }
        claudeInstalled = Self.claudeAppURL() != nil
        installedExtension = Self.findInstalledExtension()
        legacyVersion = Self.findInstalledExtension(Paths.legacyExtensionName)?.version
        // Der Installationshinweis ist erledigt, sobald die Erweiterung aktuell ist
        if extensionCurrent, message == Self.installHint { message = nil }
    }

    private static let installHint = "Confirm the installation in Claude Desktop."

    // MARK: - Installation als Claude-Erweiterung (.mcpb)

    /// Packt den mitgelieferten Server als .mcpb und öffnet ihn mit Claude Desktop.
    /// Claude zeigt dann seinen Installationsdialog und bringt Node selbst mit.
    func installExtension() {
        guard let claudeURL = Self.claudeAppURL() else {
            message = "Claude Desktop is not installed. Get it from claude.ai/download."
            return
        }
        guard let src = Paths.bundledMCP else {
            message = "Server files are missing from the app. Rebuild it with build.sh."
            return
        }
        busy = true
        let version = bundledVersion
        Task.detached {
            let out = FileManager.default.temporaryDirectory.appendingPathComponent("mailbridge-\(version).mcpb")
            try? FileManager.default.removeItem(at: out)
            let r = Shell.run("/usr/bin/ditto", ["-c", "-k", "--norsrc", "--noextattr", "--noacl", src.path, out.path])
            await MainActor.run {
                guard r.ok else {
                    self.busy = false
                    self.message = "Could not create the package: \(r.stderr)"
                    return
                }
                let config = NSWorkspace.OpenConfiguration()
                config.activates = true
                NSWorkspace.shared.open([out], withApplicationAt: claudeURL, configuration: config) { _, error in
                    Task { @MainActor in
                        self.busy = false
                        self.message = error.map { "Claude Desktop could not open the package: \($0.localizedDescription)" } ?? Self.installHint
                    }
                }
            }
        }
    }

    // MARK: - Weitere KI-Programme

    func toggleClient(_ client: AIClient, configured: Bool) {
        busy = true
        Task.detached {
            let text: String
            do {
                if configured {
                    try client.remove()
                    text = "Removed from \(client.name). Restart \(client.name) to apply."
                } else {
                    let node = try Self.requireNode()
                    try Self.copyServer()
                    try client.add(node: node, script: Paths.serverCopyEntry.path)
                    text = "Added to \(client.name). Restart \(client.name), then allow it under Permissions."
                }
            } catch {
                text = "\(client.name): \(error.localizedDescription)"
            }
            await MainActor.run {
                self.busy = false
                self.message = text
                self.refresh()
            }
        }
    }

    /// Für alle Programme, die nicht in der Liste stehen
    func copyStandardConfig() {
        busy = true
        Task.detached {
            let result = Result {
                let node = try Self.requireNode()
                try Self.copyServer()
                return try ConfigFile.standardJSON(node: node, script: Paths.serverCopyEntry.path)
            }
            await MainActor.run {
                self.busy = false
                switch result {
                case .success(let text):
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(text, forType: .string)
                    self.message = "Config copied. Paste it into the MCP settings of your app."
                case .failure(let error):
                    self.message = error.localizedDescription
                }
            }
        }
    }

    nonisolated static func requireNode() throws -> String {
        guard let node = Shell.findNode() else {
            throw SetupError("Node.js not found. Install it from nodejs.org. Only Claude Desktop works without it.")
        }
        return node
    }

    // MARK: - Claude neu starten

    func restartClaude() {
        guard let url = Self.claudeAppURL() else {
            message = "Claude Desktop not found."
            return
        }
        busy = true
        let running = Self.claudeRunning()
        running.forEach { $0.terminate() }
        Task {
            for _ in 0..<50 where running.contains(where: { !$0.isTerminated }) {
                try? await Task.sleep(nanoseconds: 200_000_000)
            }
            let config = NSWorkspace.OpenConfiguration()
            NSWorkspace.shared.openApplication(at: url, configuration: config) { _, error in
                Task { @MainActor in
                    self.busy = false
                    self.message = error.map { "Could not start Claude: \($0.localizedDescription)" }
                    self.refresh()
                }
            }
        }
    }

    // MARK: - Mail-Test

    /// Ruft das mitgelieferte JXA-Skript direkt auf. Prüft, ob Mail per Skript erreichbar ist;
    /// macOS fragt dabei einmalig, ob diese App Mail steuern darf.
    func testMail() {
        guard let script = Paths.bundledScript else {
            mailCheck = Check(state: .error, text: "Script is missing from the app")
            return
        }
        busy = true
        mailCheck = Check(state: .unknown, text: "Testing…")
        Task.detached {
            let r = Shell.run("/usr/bin/osascript", ["-l", "JavaScript", script.path, #"{"action":"list_accounts","args":{}}"#], timeout: 90)
            let check = Self.parseMailTest(r)
            await MainActor.run {
                self.busy = false
                self.mailCheck = check
            }
        }
    }

    nonisolated static func parseMailTest(_ r: ShellResult) -> Check {
        if !r.ok {
            if r.stderr.contains("-1743") || r.stderr.lowercased().contains("not authorized") {
                return Check(state: .error, text: "Access denied. Allow MailBridge > Mail under Automation.")
            }
            return Check(state: .error, text: "Error: \(r.stderr.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200))")
        }
        guard let data = r.stdout.trimmingCharacters(in: .whitespacesAndNewlines).data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return Check(state: .error, text: "Unexpected response from Mail")
        }
        guard obj["ok"] as? Bool == true, let accounts = obj["data"] as? [[String: Any]] else {
            return Check(state: .error, text: "Mail: \(obj["error"] as? String ?? "unknown error")")
        }
        if accounts.isEmpty { return Check(state: .warning, text: "Connected, but no accounts set up") }
        return Check(state: .ok, text: accounts.count == 1 ? "1 account connected" : "\(accounts.count) accounts connected")
    }

    // MARK: - IMAP-Konten

    /// Öffnet das Formular, vorausgefüllt mit den Konten aus Mail. Ohne Zugriff auf Mail bleibt es leer.
    func addAccount() {
        busy = true
        message = nil
        Task.detached {
            let found = Self.accountsInMail()
            await MainActor.run {
                self.busy = false
                let known = Set(self.imapAccounts.map(\.id))
                let candidates = found.filter { !known.contains($0.id) }
                self.form = AccountForm(candidates: candidates, account: candidates.first ?? ImapAccount())
                self.showsAccountForm = true
            }
        }
    }

    func editAccount(_ account: ImapAccount) {
        message = nil
        form = AccountForm(account: account, original: account.id)
        showsAccountForm = true
    }

    func closeForm() {
        form = AccountForm()
        showsAccountForm = false
        message = nil
    }

    /// Erst anmelden, dann speichern: Ein gespeichertes Konto funktioniert auch
    func saveAccount() {
        var account = form.account
        // Bei einem selbst eingetippten Konto fehlen noch Benutzername und Ports. Das Ergänzte bleibt aus dem Formular heraus,
        // sonst behielte es die alte Adresse, wenn der Nutzer einen Tippfehler darin verbessert.
        if !account.isICloud || account.imap.username.isEmpty || account.imap.host.isEmpty { account = account.completed() }
        if let problem = account.problem {
            form.showsServers = true
            message = problem
            return
        }
        let typed = form.password.trimmingCharacters(in: .whitespacesAndNewlines), original = form.original
        if typed.isEmpty && original == nil { message = "Enter the password."; return }
        if original != account.id, imapAccounts.contains(where: { $0.id == account.id }) { message = "This account is already set up."; return }
        busy = true
        message = "Signing in…"
        Task.detached { [account] in
            let result = Result {
                guard let password = typed.isEmpty ? Keychain.read(email: account.email) : typed else {
                    throw SetupError("Enter the password again.")
                }
                try LoginTest.run(account, password: password)
                if !typed.isEmpty { try Keychain.save(password, email: account.email) }
                var all = try AccountStore.loadForChange()
                if let i = all.firstIndex(where: { $0.id == original ?? account.id }) { all[i] = account } else { all.append(account) }
                try AccountStore.save(all)
            }
            await MainActor.run {
                self.busy = false
                switch result {
                case .success:
                    self.closeForm()
                    self.message = "\(account.name) is set up. Your AI app uses it right away."
                    self.refresh()
                case .failure(let error):
                    self.form.showsServers = true
                    self.message = error.localizedDescription
                }
            }
        }
    }

    func removeAccount(_ account: ImapAccount) {
        do {
            try AccountStore.save(try AccountStore.loadForChange().filter { $0.id != account.id })
            message = "\(account.name) was removed from MailBridge. The account in Mail stays as it is."
            Task.detached {
                guard !Keychain.delete(email: account.email) else { return }
                await MainActor.run {
                    self.message = "\(account.name) was removed, but its password is still in the keychain. " +
                        "Delete the entry “MailBridge (\(account.id))” in Keychain Access."
                }
            }
        } catch {
            message = "Could not remove the account: \(error.localizedDescription)"
        }
        refresh()
    }

    /// Das erste Konto ist der Absender, wenn keiner angegeben ist
    func makeDefault(_ account: ImapAccount) {
        do {
            try AccountStore.save([account] + AccountStore.loadForChange().filter { $0.id != account.id })
        } catch {
            message = "Could not save: \(error.localizedDescription)"
        }
        refresh()
    }

    nonisolated static func accountsInMail() -> [ImapAccount] {
        struct Answer: Decodable { let data: [ImapAccount]? }
        guard let script = Paths.bundledScript else { return [] }
        let r = Shell.run("/usr/bin/osascript", ["-l", "JavaScript", script.path, #"{"action":"account_settings","args":{}}"#], timeout: 60)
        return ((try? JSONDecoder().decode(Answer.self, from: Data(r.stdout.utf8)))?.data ?? []).map { $0.completed() }
    }

    // MARK: - Systemeinstellungen, Anmeldung

    func openAutomationSettings() { NSWorkspace.shared.open(Paths.automationPane) }
    func openAccessibilitySettings() { NSWorkspace.shared.open(Paths.accessibilityPane) }

    func setLaunchAtLogin(_ on: Bool) {
        do {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
        } catch {
            message = "Could not change the login item: \(error.localizedDescription)"
        }
        launchAtLogin = SMAppService.mainApp.status == .enabled
    }

    // MARK: - Hilfsfunktionen

    nonisolated static func readBundledVersion() -> String? {
        guard let url = Paths.bundledMCP?.appendingPathComponent("manifest.json") else { return nil }
        return readManifest(url)?["version"] as? String
    }

    nonisolated static func readManifest(_ url: URL) -> [String: Any]? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    static func claudeAppURL() -> URL? {
        for id in Paths.claudeBundleIDs {
            if let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) { return url }
        }
        let fallback = URL(fileURLWithPath: "/Applications/Claude.app")
        return FileManager.default.fileExists(atPath: fallback.path) ? fallback : nil
    }

    static func claudeRunning() -> [NSRunningApplication] {
        Paths.claudeBundleIDs.flatMap { NSRunningApplication.runningApplications(withBundleIdentifier: $0) }
    }

    /// Sucht in „Claude Extensions“ nach einem Ordner, dessen manifest.json diesen Namen hat.
    nonisolated static func findInstalledExtension(_ name: String = Paths.extensionName) -> InstalledExtension? {
        let fm = FileManager.default
        guard let dirs = try? fm.contentsOfDirectory(at: Paths.claudeExtensions, includingPropertiesForKeys: nil) else { return nil }
        var best: InstalledExtension?
        for dir in dirs {
            guard let m = readManifest(dir.appendingPathComponent("manifest.json")),
                  m["name"] as? String == name else { continue }
            let v = m["version"] as? String ?? "?"
            if best == nil || Version.compare(v, best!.version) > 0 { best = InstalledExtension(version: v, folder: dir) }
        }
        return best
    }

    /// Kopiert den mitgelieferten Server nach ~/Library/Application Support/MailBridge
    nonisolated static func copyServer() throws {
        guard let src = Paths.bundledMCP else { throw SetupError("Server files are missing from the app.") }
        let fm = FileManager.default
        try fm.createDirectory(at: Paths.appSupport, withIntermediateDirectories: true)
        // Erst vollständig kopieren, dann tauschen: scheitert das Kopieren, bleibt der alte Server nutzbar
        let fresh = Paths.serverCopy.appendingPathExtension("new")
        try? fm.removeItem(at: fresh)
        try fm.copyItem(at: src, to: fresh)
        if fm.fileExists(atPath: Paths.serverCopy.path) { try fm.removeItem(at: Paths.serverCopy) }
        try fm.moveItem(at: fresh, to: Paths.serverCopy)
    }
}
