import Foundation

// Prüft an Wegwerf-Dateien, dass nur der eigene Eintrag geändert wird
let dir = FileManager.default.temporaryDirectory.appendingPathComponent("mailbridge-test-\(UUID().uuidString)")
func text(_ u: URL) -> String { (try? String(contentsOf: u, encoding: .utf8)) ?? "" }
func client(_ file: String, _ format: AIClient.Format) -> AIClient {
    AIClient(name: file, bundleIDs: [], config: dir.appendingPathComponent(file), format: format)
}

let new = client("neu/mcp.json", .json(key: "servers"))
try new.add(node: "/n", script: "/s p/i.js")
precondition(new.isConfigured())

let json = client("a.json", .json(key: "mcpServers"))
try Data(#"{"x":1,"mcpServers":{"other":{"command":"c"}}}"#.utf8).write(to: json.config)
try json.add(node: "/n", script: "/s")
try json.remove()
let cfg = try ConfigFile.readJSON(json.config)
precondition(cfg["x"] as? Int == 1 && (cfg["mcpServers"] as? [String: Any])?.keys.sorted() == ["other"])

let commented = client("c.json", .json(key: "servers"))
let original = "{ // Kommentar\n \"servers\": {} }x"
try Data(original.utf8).write(to: commented.config)
do { try commented.add(node: "/n", script: "/s"); preconditionFailure("muss abbrechen") } catch {}
precondition(text(commented.config) == original)

let toml = client("config.toml", .toml)
let before = "model = \"x\"\n\n[projects.\"/a [b]\"]\ntrust_level = \"trusted\"\n"
try Data(before.utf8).write(to: toml.config)
try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: toml.config.path)
try toml.add(node: "/n", script: "/A \"B\"/i.js")
try toml.add(node: "/n", script: "/A \"B\"/i.js")
precondition(toml.isConfigured() && text(toml.config).hasPrefix(before))
precondition(text(toml.config).components(separatedBy: "[mcp_servers.mailbridge]").count == 2)
let mode = try FileManager.default.attributesOfItem(atPath: toml.config.path)[.posixPermissions] as? Int
precondition(mode == 0o600)
try toml.remove()
precondition(!toml.isConfigured() && text(toml.config).trimmingCharacters(in: .newlines) == before.trimmingCharacters(in: .newlines))

try FileManager.default.removeItem(at: dir)
print("ok")
