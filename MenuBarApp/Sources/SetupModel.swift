import AppKit
import Foundation
import ServiceManagement

enum CheckState: Sendable {
    case ok, warning, error, unknown
}

struct Check: Sendable {
    var state: CheckState
    var text: String
    static let pending = Check(state: .unknown, text: "Wird geprüft …")
}

struct InstalledExtension {
    let version: String
    let folder: URL
}

/// Zustand und Aktionen der Menüleisten-App.
@MainActor
final class SetupModel: ObservableObject {
    @Published var claude = Check.pending
    @Published var extensionCheck = Check.pending
    @Published var configCheck = Check.pending
    @Published var mailCheck = Check(state: .unknown, text: "Noch nicht getestet")
    @Published var busy = false
    @Published var message: String?
    @Published var launchAtLogin = false

    @Published private(set) var installedExtension: InstalledExtension?
    @Published private(set) var configEntryPresent = false
    @Published private(set) var claudeInstalled = false

    let bundledVersion: String

    init() {
        bundledVersion = Self.readBundledVersion() ?? "?"
        launchAtLogin = SMAppService.mainApp.status == .enabled
        refresh()
    }

    // MARK: - Anzeige

    var isReady: Bool {
        claude.state == .ok && (extensionCheck.state == .ok || configCheck.state == .ok)
    }

    var menuBarSymbol: String { isReady ? "envelope" : "envelope.badge" }

    var installButtonTitle: String {
        guard let ext = installedExtension else { return "In Claude Desktop installieren" }
        return Self.compare(ext.version, bundledVersion) < 0 ? "Auf \(bundledVersion) aktualisieren" : "Erneut installieren"
    }

    // MARK: - Status

    func refresh() {
        let claudeURL = Self.claudeAppURL()
        claudeInstalled = claudeURL != nil
        if claudeURL == nil {
            claude = Check(state: .error, text: "Claude Desktop nicht gefunden")
        } else if Self.claudeRunning().isEmpty {
            claude = Check(state: .ok, text: "Claude Desktop installiert (nicht gestartet)")
        } else {
            claude = Check(state: .ok, text: "Claude Desktop läuft")
        }

        installedExtension = Self.findInstalledExtension()
        if let ext = installedExtension {
            if Self.compare(ext.version, bundledVersion) < 0 {
                extensionCheck = Check(state: .warning, text: "Erweiterung \(ext.version) installiert, \(bundledVersion) verfügbar")
            } else {
                extensionCheck = Check(state: .ok, text: "Erweiterung \(ext.version) installiert")
            }
        } else {
            extensionCheck = Check(state: .warning, text: "Erweiterung nicht installiert")
        }

        let entry = Self.readConfigEntry()
        configEntryPresent = entry != nil
        if let entry {
            if FileManager.default.fileExists(atPath: entry) {
                configCheck = Check(state: installedExtension == nil ? .ok : .warning,
                                    text: installedExtension == nil
                                        ? "Eintrag in claude_desktop_config.json aktiv"
                                        : "Zusätzlich Eintrag in claude_desktop_config.json (doppelt, einen entfernen)")
            } else {
                configCheck = Check(state: .error, text: "Eintrag in claude_desktop_config.json zeigt auf fehlende Datei")
            }
        } else {
            configCheck = Check(state: .unknown, text: "Kein Eintrag in claude_desktop_config.json")
        }
    }

    // MARK: - Installation als Claude-Erweiterung (.mcpb)

    /// Packt den mitgelieferten Server als .mcpb und öffnet ihn mit Claude Desktop.
    /// Claude zeigt dann seinen Installationsdialog und bringt Node selbst mit.
    func installExtension() {
        guard let claudeURL = Self.claudeAppURL() else {
            message = "Claude Desktop ist nicht installiert. Bitte zuerst von claude.ai/download installieren."
            return
        }
        guard let src = Paths.bundledMCP else {
            message = "Server-Dateien fehlen im App-Bundle. App mit build.sh neu bauen."
            return
        }
        busy = true
        let version = bundledVersion
        Task.detached {
            let out = FileManager.default.temporaryDirectory.appendingPathComponent("apple-mail-mcp-\(version).mcpb")
            try? FileManager.default.removeItem(at: out)
            let r = Shell.run("/usr/bin/ditto", ["-c", "-k", "--norsrc", "--noextattr", "--noacl", src.path, out.path])
            await MainActor.run {
                guard r.ok else {
                    self.busy = false
                    self.message = "Paket konnte nicht erstellt werden: \(r.stderr)"
                    return
                }
                let config = NSWorkspace.OpenConfiguration()
                config.activates = true
                NSWorkspace.shared.open([out], withApplicationAt: claudeURL, configuration: config) { _, error in
                    Task { @MainActor in
                        self.busy = false
                        if let error {
                            self.message = "Claude Desktop konnte das Paket nicht öffnen: \(error.localizedDescription)"
                        } else {
                            var text = "Claude Desktop zeigt jetzt den Installationsdialog. Dort „Installieren“ bestätigen, danach hier „Aktualisieren“."
                            if self.configEntryPresent {
                                text += " Hinweis: Es gibt zusätzlich einen Eintrag in claude_desktop_config.json. Unter „Erweitert“ entfernen, sonst sind die Tools doppelt da."
                            }
                            self.message = text
                        }
                    }
                }
            }
        }
    }

    // MARK: - Einrichtung ohne Erweiterung (claude_desktop_config.json)

    func installViaConfig() {
        busy = true
        Task.detached {
            let result: String
            do {
                guard let node = Shell.findNode() else {
                    throw SetupError("Node.js nicht gefunden. Entweder Node.js installieren oder „In Claude Desktop installieren“ nutzen (bringt Node mit).")
                }
                try Self.copyServer()
                try Self.updateConfig { servers in
                    servers[Paths.configKey] = ["command": node, "args": [Paths.serverCopyEntry.path]] as [String: Any]
                }
                result = "In claude_desktop_config.json eingetragen (Node: \(node)). Claude Desktop neu starten, damit es greift."
            } catch {
                result = "Einrichtung fehlgeschlagen: \(error.localizedDescription)"
            }
            await MainActor.run {
                self.busy = false
                self.message = result
                self.refresh()
            }
        }
    }

    func removeConfigEntry() {
        do {
            try Self.updateConfig { servers in servers.removeValue(forKey: Paths.configKey) }
            message = "Eintrag aus claude_desktop_config.json entfernt. Claude Desktop neu starten."
        } catch {
            message = "Entfernen fehlgeschlagen: \(error.localizedDescription)"
        }
        refresh()
    }

    /// Befehl für Claude Code in die Zwischenablage legen
    func copyClaudeCodeCommand() {
        busy = true
        Task.detached {
            let text: String
            var command: String?
            do {
                guard let node = Shell.findNode() else {
                    throw SetupError("Node.js nicht gefunden. Claude Code braucht Node.js.")
                }
                try Self.copyServer()
                command = "claude mcp add --scope user \(Paths.configKey) -- \"\(node)\" \"\(Paths.serverCopyEntry.path)\""
                text = "Befehl kopiert. Im Terminal einfügen und ausführen. Für Antworten zusätzlich „claude.app“ (bzw. dein Terminal) unter Gerätesteuerung und Datenzugriff erlauben."
            } catch {
                text = error.localizedDescription
            }
            let cmd = command
            await MainActor.run {
                if let cmd {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(cmd, forType: .string)
                }
                self.busy = false
                self.message = text
            }
        }
    }

    // MARK: - Claude neu starten

    func restartClaude() {
        guard let url = Self.claudeAppURL() else {
            message = "Claude Desktop nicht gefunden."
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
                    self.message = error.map { "Start fehlgeschlagen: \($0.localizedDescription)" } ?? "Claude Desktop wurde neu gestartet."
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
            mailCheck = Check(state: .error, text: "Skript fehlt im App-Bundle")
            return
        }
        busy = true
        mailCheck = Check(state: .unknown, text: "Teste …")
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
                return Check(state: .error, text: "Zugriff verweigert. Unter Automation „Apple Mail MCP“ > Mail erlauben.")
            }
            return Check(state: .error, text: "Fehler: \(r.stderr.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200))")
        }
        guard let data = r.stdout.trimmingCharacters(in: .whitespacesAndNewlines).data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return Check(state: .error, text: "Unerwartete Antwort von Mail")
        }
        guard obj["ok"] as? Bool == true, let accounts = obj["data"] as? [[String: Any]] else {
            return Check(state: .error, text: "Mail meldet: \(obj["error"] as? String ?? "unbekannter Fehler")")
        }
        if accounts.isEmpty { return Check(state: .warning, text: "Mail erreichbar, aber keine Konten eingerichtet") }
        let names = accounts.compactMap { $0["name"] as? String }.joined(separator: ", ")
        return Check(state: .ok, text: "Mail erreichbar: \(accounts.count) Konto/Konten (\(names))")
    }

    // MARK: - Systemeinstellungen, Anmeldung

    func openAutomationSettings() { NSWorkspace.shared.open(Paths.automationPane) }
    func openAccessibilitySettings() { NSWorkspace.shared.open(Paths.accessibilityPane) }

    func setLaunchAtLogin(_ on: Bool) {
        do {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
        } catch {
            message = "Anmeldeobjekt konnte nicht geändert werden: \(error.localizedDescription)"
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

    /// Sucht in „Claude Extensions“ nach einem Ordner, dessen manifest.json name == apple-mail-mcp hat.
    nonisolated static func findInstalledExtension() -> InstalledExtension? {
        let fm = FileManager.default
        guard let dirs = try? fm.contentsOfDirectory(at: Paths.claudeExtensions, includingPropertiesForKeys: nil) else { return nil }
        var best: InstalledExtension?
        for dir in dirs {
            guard let m = readManifest(dir.appendingPathComponent("manifest.json")),
                  m["name"] as? String == Paths.extensionName else { continue }
            let v = m["version"] as? String ?? "?"
            if best == nil || compare(v, best!.version) > 0 { best = InstalledExtension(version: v, folder: dir) }
        }
        return best
    }

    /// Liefert den Pfad zum Server, falls ein Eintrag in claude_desktop_config.json existiert.
    nonisolated static func readConfigEntry() -> String? {
        guard let cfg = readManifest(Paths.claudeConfig),
              let servers = cfg["mcpServers"] as? [String: Any],
              let entry = servers[Paths.configKey] as? [String: Any] else { return nil }
        let args = entry["args"] as? [String] ?? []
        return args.first(where: { $0.hasSuffix(".js") }) ?? args.first ?? ""
    }

    /// Ändert mcpServers in claude_desktop_config.json, lässt alles andere unverändert und legt vorher eine Sicherung an.
    nonisolated static func updateConfig(_ change: (inout [String: Any]) -> Void) throws {
        let fm = FileManager.default
        var cfg: [String: Any] = [:]
        if fm.fileExists(atPath: Paths.claudeConfig.path) {
            let data = try Data(contentsOf: Paths.claudeConfig)
            if !data.isEmpty {
                guard let parsed = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
                    throw SetupError("claude_desktop_config.json ist kein gültiges JSON. Bitte erst von Hand reparieren, die Datei wurde nicht verändert.")
                }
                cfg = parsed
            }
            let backup = Paths.claudeConfig.appendingPathExtension("bak")
            try? fm.removeItem(at: backup)
            try fm.copyItem(at: Paths.claudeConfig, to: backup)
        } else {
            try fm.createDirectory(at: Paths.claudeSupport, withIntermediateDirectories: true)
        }
        var servers = cfg["mcpServers"] as? [String: Any] ?? [:]
        change(&servers)
        cfg["mcpServers"] = servers
        let out = try JSONSerialization.data(withJSONObject: cfg, options: [.prettyPrinted, .withoutEscapingSlashes])
        try out.write(to: Paths.claudeConfig, options: .atomic)
    }

    /// Kopiert den mitgelieferten Server nach ~/Library/Application Support/Apple Mail MCP
    nonisolated static func copyServer() throws {
        guard let src = Paths.bundledMCP else { throw SetupError("Server-Dateien fehlen im App-Bundle.") }
        let fm = FileManager.default
        try fm.createDirectory(at: Paths.appSupport, withIntermediateDirectories: true)
        if fm.fileExists(atPath: Paths.serverCopy.path) { try fm.removeItem(at: Paths.serverCopy) }
        try fm.copyItem(at: src, to: Paths.serverCopy)
    }

    /// Vergleicht Versionsnummern wie 1.2.0 und 1.10.1 (−1, 0, 1)
    nonisolated static func compare(_ a: String, _ b: String) -> Int {
        let pa = a.split(separator: ".").map { Int($0) ?? 0 }
        let pb = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(pa.count, pb.count) {
            let x = i < pa.count ? pa[i] : 0, y = i < pb.count ? pb[i] : 0
            if x != y { return x < y ? -1 : 1 }
        }
        return 0
    }
}

struct SetupError: LocalizedError {
    let text: String
    init(_ text: String) { self.text = text }
    var errorDescription: String? { text }
}
