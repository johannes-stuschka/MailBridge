import Foundation

/// Ein KI-Programm, das lokale MCP-Server aus einer eigenen Config-Datei startet.
struct AIClient: Identifiable, Sendable {
    enum Format: Sendable, Equatable {
        case json(key: String)
        case toml
        /// Claude Code schreibt seine Datei laufend selbst, darum nur über die eigene CLI ändern
        case claudeCLI
    }

    let name: String
    let bundleIDs: [String]
    let config: URL
    let format: Format
    var id: String { name }

    /// Pfad der Claude-Code-CLI, sonst nil
    var executable: String? {
        guard format == .claudeCLI else { return nil }
        return [Paths.home.path + "/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"]
            .first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    static let all: [AIClient] = [
        AIClient(name: "Claude Code", bundleIDs: [], config: Paths.home.appendingPathComponent(".claude.json"), format: .claudeCLI),
        AIClient(name: "Cursor", bundleIDs: ["com.todesktop.230313mzl4w4u92"],
                 config: Paths.home.appendingPathComponent(".cursor/mcp.json"), format: .json(key: "mcpServers")),
        AIClient(name: "VS Code", bundleIDs: ["com.microsoft.VSCode"],
                 config: Paths.appSupport.appendingPathComponent("Code/User/mcp.json"), format: .json(key: "servers")),
        AIClient(name: "LM Studio", bundleIDs: ["ai.elementlabs.lmstudio"],
                 config: Paths.home.appendingPathComponent(".lmstudio/mcp.json"), format: .json(key: "mcpServers")),
        // ChatGPT-App, Codex-App und Codex CLI teilen sich diese Datei
        AIClient(name: "ChatGPT / Codex", bundleIDs: ["com.openai.codex", "com.openai.chat"],
                 config: Paths.home.appendingPathComponent(".codex/config.toml"), format: .toml)
    ]

    func isConfigured() -> Bool {
        switch format {
        case .json, .claudeCLI:
            var key = "mcpServers"
            if case .json(let k) = format { key = k }
            guard let cfg = try? ConfigFile.readJSON(config) else { return false }
            return (cfg[key] as? [String: Any])?[Paths.configKey] != nil
        case .toml:
            return (try? String(contentsOf: config, encoding: .utf8)).map { ConfigFile.tomlHasServer($0) } ?? false
        }
    }

    func add(node: String, script: String) throws {
        switch format {
        case .json(let key):
            let entry: [String: Any] = ["type": "stdio", "command": node, "args": [script]]
            try ConfigFile.updateJSON(config, key: key) { $0[Paths.configKey] = entry }
        case .toml:
            let old = FileManager.default.fileExists(atPath: config.path) ? try String(contentsOf: config, encoding: .utf8) : ""
            try ConfigFile.write(Data(ConfigFile.tomlAdding(old, node: node, script: script).utf8), to: config)
        case .claudeCLI:
            try runCLI(["mcp", "add", "--scope", "user", Paths.configKey, "--", node, script])
        }
    }

    func remove() throws {
        switch format {
        case .json(let key):
            try ConfigFile.updateJSON(config, key: key) { $0.removeValue(forKey: Paths.configKey) }
        case .toml:
            let old = try String(contentsOf: config, encoding: .utf8)
            try ConfigFile.write(Data(ConfigFile.tomlRemoving(old).utf8), to: config)
        case .claudeCLI:
            try runCLI(["mcp", "remove", "--scope", "user", Paths.configKey])
        }
    }

    private func runCLI(_ args: [String]) throws {
        guard let executable else { throw SetupError("Claude Code not found.") }
        // Login-Shell, weil eine per npm installierte CLI node im PATH braucht
        let r = Shell.run("/bin/zsh", ["-lc", "exec \"$0\" \"$@\"", executable] + args, timeout: 30)
        guard r.ok else { throw SetupError((r.stderr.isEmpty ? r.stdout : r.stderr).trimmingCharacters(in: .whitespacesAndNewlines)) }
    }
}

/// Ändert Config-Dateien anderer Programme: nur den eigenen Eintrag, mit Sicherung (.bak).
enum ConfigFile {
    static func readJSON(_ url: URL) throws -> [String: Any] {
        guard FileManager.default.fileExists(atPath: url.path) else { return [:] }
        let data = try Data(contentsOf: url)
        if data.isEmpty { return [:] }
        guard let parsed = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            throw SetupError("\(url.lastPathComponent) is not plain JSON (comments?). Nothing was changed. Copy the config and add it by hand.")
        }
        return parsed
    }

    static func updateJSON(_ url: URL, key: String, _ change: (inout [String: Any]) -> Void) throws {
        var cfg = try readJSON(url)
        if let existing = cfg[key], !(existing is [String: Any]) {
            throw SetupError("“\(key)” in \(url.lastPathComponent) has an unexpected format. Nothing was changed.")
        }
        var servers = cfg[key] as? [String: Any] ?? [:]
        change(&servers)
        cfg[key] = servers
        try write(JSONSerialization.data(withJSONObject: cfg, options: [.prettyPrinted, .withoutEscapingSlashes]), to: url)
    }

    static func write(_ data: Data, to url: URL) throws {
        let fm = FileManager.default
        // Symlinks (Dotfiles) auflösen, sonst ersetzt atomares Schreiben den Link durch eine Datei
        let target = url.resolvingSymlinksInPath()
        var permissions: Any?
        if fm.fileExists(atPath: target.path) {
            permissions = try fm.attributesOfItem(atPath: target.path)[.posixPermissions]
            let backup = target.appendingPathExtension("bak")
            try? fm.removeItem(at: backup)
            try fm.copyItem(at: target, to: backup)
        } else {
            try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        }
        try data.write(to: target, options: .atomic)
        if let permissions { try fm.setAttributes([.posixPermissions: permissions], ofItemAtPath: target.path) }
    }

    /// Für alle übrigen Programme: das übliche mcpServers-Format
    static func standardJSON(node: String, script: String) throws -> String {
        let cfg = ["mcpServers": [Paths.configKey: ["command": node, "args": [script]] as [String: Any]]]
        return String(decoding: try JSONSerialization.data(withJSONObject: cfg, options: [.prettyPrinted, .withoutEscapingSlashes]), as: UTF8.self)
    }

    // MARK: TOML (nur der eigene Abschnitt)

    private static var tomlHeader: String { "[mcp_servers.\(Paths.configKey)]" }

    static func tomlHasServer(_ text: String) -> Bool {
        text.components(separatedBy: "\n").contains { $0.trimmingCharacters(in: .whitespaces) == tomlHeader }
    }

    static func tomlAdding(_ text: String, node: String, script: String) -> String {
        func quoted(_ s: String) -> String {
            "\"" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
        }
        let rest = tomlRemoving(text).trimmingCharacters(in: .newlines)
        return (rest.isEmpty ? "" : rest + "\n\n") + "\(tomlHeader)\ncommand = \(quoted(node))\nargs = [\(quoted(script))]\n"
    }

    /// Entfernt den eigenen Abschnitt samt Unterabschnitten (z. B. .env), alles andere bleibt Zeichen für Zeichen gleich
    static func tomlRemoving(_ text: String) -> String {
        var skipping = false
        return text.components(separatedBy: "\n").filter { line in
            let t = line.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("[") { skipping = t == tomlHeader || t.hasPrefix(tomlHeader.dropLast() + ".") }
            return !skipping
        }.joined(separator: "\n")
    }
}

struct SetupError: LocalizedError {
    let text: String
    init(_ text: String) { self.text = text }
    var errorDescription: String? { text }
}
