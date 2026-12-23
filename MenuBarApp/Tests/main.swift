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

// IMAP-Konten: Vorgaben, Datei, Schlüsselbund, Anmeldetest
let icloud = ImapAccount(email: "a.b@icloud.com", name: "iCloud").completed()
precondition(icloud.imap == MailServer(host: "imap.mail.me.com", port: 993, username: "a.b") && icloud.smtp.username == "a.b@icloud.com" && icloud.problem == nil)
var hosted = ImapAccount(email: " x@example.com", smtp: MailServer(host: "mail.example.com", port: 25)).completed()
precondition(hosted.problem == "Enter the IMAP server." && hosted.smtp.port == 587 && hosted.imap.username == "x@example.com")
hosted.imap.host = "mail.example.com"
precondition(hosted.problem == nil)

let store = dir.appendingPathComponent("konten/accounts.json")
let missing = try AccountStore.load(store)
precondition(missing.isEmpty)
try AccountStore.save([icloud, hosted], to: store)
let stored = try AccountStore.load(store)
precondition(stored == [icloud, hosted] && !text(store).contains("password"))
let storeMode = try FileManager.default.attributesOfItem(atPath: store.path)[.posixPermissions] as? Int
precondition(storeMode == 0o600)
let folderMode = try FileManager.default.attributesOfItem(atPath: store.deletingLastPathComponent().path)[.posixPermissions] as? Int
precondition(folderMode == 0o700)
try Data("{\"accounts\":[".utf8).write(to: store)
let repaired = try AccountStore.loadForChange(store)
let aside = store.deletingLastPathComponent().appendingPathComponent("accounts.damaged.json")
precondition(repaired.isEmpty && !FileManager.default.fileExists(atPath: store.path) && text(aside).hasPrefix("{\"accounts\""))

let secret = #"pä"s\s $wört'"#, testService = "de.stuschka.mailbridge.test"
try Keychain.save("alt", email: "X@example.com", service: testService)
try Keychain.save(secret, email: "x@example.com", service: testService)
precondition(Keychain.read(email: "x@example.com", service: testService) == secret)
let deleted = Keychain.delete(email: "x@example.com", service: testService), deletedAgain = Keychain.delete(email: "x@example.com", service: testService)
precondition(deleted && deletedAgain)
precondition(Keychain.read(email: "x@example.com", service: testService) == nil)

precondition(LoginTest.config(hosted.smtp, scheme: "smtp", password: secret).contains(#"user = "x@example.com:pä\"s\\s $wört'""#))
do {
    try LoginTest.run(ImapAccount(imap: MailServer(host: "127.0.0.1", port: 1, username: "x")), password: "p")
    preconditionFailure("muss scheitern")
} catch { precondition(error.localizedDescription == "IMAP: no connection to 127.0.0.1 on port 1.", error.localizedDescription) }
let curl = Shell.run("/usr/bin/curl", ["--version"]).stdout
precondition(curl.contains("imaps") && curl.contains("smtps"))

try FileManager.default.removeItem(at: dir)
print("ok")

// Update-Ablauf gegen einen lokalen Server: prüfen, ablehnen, austauschen
precondition(Version.compare("1.10.0", "1.9.9") > 0 && Version.compare("1.3.0", "1.3") == 0)
let fm = FileManager.default
let root = fm.temporaryDirectory.appendingPathComponent("mailbridge-update-\(UUID().uuidString)")
let web = root.appendingPathComponent("web"), installed = root.appendingPathComponent("Apps/MailBridge.app")
func makeApp(_ app: URL, version: String, id: String = "de.stuschka.mailbridge") throws {
    let macOS = app.appendingPathComponent("Contents/MacOS")
    try fm.createDirectory(at: macOS, withIntermediateDirectories: true)
    try fm.copyItem(atPath: "/usr/bin/true", toPath: macOS.appendingPathComponent("MailBridge").path)
    let info: NSDictionary = ["CFBundleIdentifier": id, "CFBundleShortVersionString": version, "CFBundleExecutable": "MailBridge", "CFBundlePackageType": "APPL"]
    try info.write(to: app.appendingPathComponent("Contents/Info.plist"))
    precondition(Shell.run("/usr/bin/codesign", ["--force", "--sign", "-", app.path]).ok)
}
func installedVersion() -> String? {
    NSDictionary(contentsOf: installed.appendingPathComponent("Contents/Info.plist"))?["CFBundleShortVersionString"] as? String
}
try fm.createDirectory(at: web, withIntermediateDirectories: true)
try makeApp(installed, version: "1.0.0")
let port = 20000 + Int(getpid()) % 20000, base = "http://127.0.0.1:\(port)"
let server = Process()
server.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
server.arguments = ["-m", "http.server", "\(port)", "--bind", "127.0.0.1", "--directory", web.path]
server.standardError = FileHandle.nullDevice
server.standardOutput = FileHandle.nullDevice
try server.run()
defer { server.terminate() }

func publish(_ version: String, id: String = "de.stuschka.mailbridge", appVersion: String? = nil, digest: String? = nil) throws {
    let app = root.appendingPathComponent("new/MailBridge.app"), zip = web.appendingPathComponent("MailBridge.zip")
    try? fm.removeItem(at: app)
    try? fm.removeItem(at: zip)
    try makeApp(app, version: appVersion ?? version, id: id)
    precondition(Shell.run("/usr/bin/ditto", ["-c", "-k", "--keepParent", app.path, zip.path]).ok)
    let sum = Shell.run("/usr/bin/shasum", ["-a", "256", zip.path]).stdout.prefix(64)
    let json = #"{"tag_name":"v\#(version)","assets":[{"name":"MailBridge.zip","browser_download_url":"\#(base)/MailBridge.zip","digest":"sha256:\#(digest ?? String(sum))"}]}"#
    try Data(json.utf8).write(to: web.appendingPathComponent("latest"))
}
let api = URL(string: base + "/latest")!
try publish("1.1.0")
for _ in 0..<50 where (try? await URLSession.shared.data(from: api)) == nil { try await Task.sleep(nanoseconds: 100_000_000) }

let upToDate = try await Updater.check(api, current: "1.1.0")
precondition(upToDate == nil)
for bad in ["digest", "id", "version"] {
    try publish("1.1.0", id: bad == "id" ? "com.example.other" : "de.stuschka.mailbridge",
                appVersion: bad == "version" ? "1.0.5" : nil, digest: bad == "digest" ? String(repeating: "0", count: 64) : nil)
    let release = try await Updater.check(api, current: "1.0.0")!
    var rejected = false
    do { try await Updater.install(release, over: installed) } catch { rejected = true }
    precondition(rejected && installedVersion() == "1.0.0", "\(bad) muss abgelehnt werden")
}
try publish("1.1.0")
let release = try await Updater.check(api, current: "1.0.0")!
try await Updater.install(release, over: installed)
precondition(installedVersion() == "1.1.0" && Shell.run("/usr/bin/codesign", ["--verify", "--strict", installed.path]).ok)
try? fm.removeItem(at: root)
print("update ok")
