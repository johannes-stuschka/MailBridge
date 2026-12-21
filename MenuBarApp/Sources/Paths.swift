import Foundation

/// Alle Orte, die die App liest oder beschreibt.
enum Paths {
    static let home = FileManager.default.homeDirectoryForCurrentUser
    static let appSupport = home.appendingPathComponent("Library/Application Support", isDirectory: true)

    /// Claude Desktop
    static let claudeSupport = appSupport.appendingPathComponent("Claude", isDirectory: true)
    static let claudeExtensions = claudeSupport.appendingPathComponent("Claude Extensions", isDirectory: true)
    static let claudeBundleIDs = ["com.anthropic.claudefordesktop", "com.anthropic.claude"]

    /// Kopie des Servers fuer die alle Programme ausser Claude Desktop
    static let serverCopy = appSupport.appendingPathComponent("MailBridge", isDirectory: true)
    static var serverCopyEntry: URL { serverCopy.appendingPathComponent("server/index.js") }

    /// IMAP-Konten. Nicht im Ordner der Serverkopie, der wird bei jedem Update ersetzt.
    static let accountsFile = appSupport.appendingPathComponent("de.stuschka.mailbridge/accounts.json")
    static let appPasswordPage = URL(string: "https://account.apple.com/account/manage")!

    /// Im App-Bundle mitgelieferter Server (manifest.json, server/, LICENSE, README.md)
    static var bundledMCP: URL? { Bundle.main.resourceURL?.appendingPathComponent("mcp", isDirectory: true) }
    static var bundledScript: URL? { bundledMCP?.appendingPathComponent("server/mail.jxa.js") }

    /// Name des Eintrags in den Config-Dateien
    static let configKey = "mailbridge"
    /// Interne Kennung der Erweiterung: nicht umbenennen, sonst installiert Claude sie doppelt statt als Update
    static let extensionName = "mailbridge"
    static let legacyExtensionName = "apple-mail-mcp"

    /// Systemeinstellungen
    static let automationPane = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation")!
    static let accessibilityPane = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!
}
