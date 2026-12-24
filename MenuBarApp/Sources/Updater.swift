import CryptoKit
import Foundation

/// Updates über GitHub-Releases.
/// shortcut: vertraut HTTPS und der SHA-256 von GitHub und prüft nicht, wer die App signiert hat; wer das GitHub-Konto übernimmt, kann Updates ausliefern. Eine Prüfung der Team-ID hilft erst, wenn der Signaturschlüssel nicht mehr in GitHub Actions liegt.
enum Updater {
    static let api = URL(string: "https://api.github.com/repos/johannes-stuschka/MailBridge/releases/latest")!
    static let releasePage = URL(string: "https://github.com/johannes-stuschka/MailBridge/releases/latest")!
    static let assetName = "MailBridge.zip"

    struct Release: Sendable {
        let version: String
        let zip: URL
        let sha256: String
    }

    private struct Response: Decodable {
        struct Asset: Decodable {
            let name: String
            let browser_download_url: URL
            let digest: String?
        }
        let tag_name: String
        let assets: [Asset]
    }

    /// Neuestes Release, falls es neuer als `current` ist und die App enthält
    static func check(_ api: URL = api, current: String) async throws -> Release? {
        var request = URLRequest(url: api, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw SetupError("GitHub did not answer as expected.") }
        let latest = try JSONDecoder().decode(Response.self, from: data)
        let version = latest.tag_name.hasPrefix("v") ? String(latest.tag_name.dropFirst()) : latest.tag_name
        guard Version.compare(version, current) > 0,
              let asset = latest.assets.first(where: { $0.name == assetName }),
              let digest = asset.digest, digest.hasPrefix("sha256:") else { return nil }
        return Release(version: version, zip: asset.browser_download_url, sha256: String(digest.dropFirst(7)))
    }

    /// Lädt das Release, prüft es und tauscht die App unter `target` aus. Bei jedem Fehler bleibt die alte App stehen.
    static func install(_ release: Release, over target: URL) async throws {
        let fm = FileManager.default
        guard target.pathExtension == "app", !target.path.contains("/AppTranslocation/"),
              fm.isWritableFile(atPath: target.deletingLastPathComponent().path) else {
            throw SetupError("Move MailBridge to your Applications folder first, then update.")
        }
        let (download, response) = try await URLSession.shared.download(from: release.zip)
        defer { try? fm.removeItem(at: download) }
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw SetupError("Download failed.") }
        let hash = SHA256.hash(data: try Data(contentsOf: download)).map { String(format: "%02x", $0) }.joined()
        guard hash == release.sha256.lowercased() else { throw SetupError("The download is damaged. Nothing was changed.") }

        // Ordner auf demselben Volume wie die App, damit der Tausch ein reines Umbenennen ist
        let work = try fm.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: target, create: true)
        defer { try? fm.removeItem(at: work) }
        let unzip = Shell.run("/usr/bin/ditto", ["-x", "-k", download.path, work.path])
        let app = work.appendingPathComponent("MailBridge.app")
        guard unzip.ok, let info = NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist")),
              info["CFBundleIdentifier"] as? String == "de.stuschka.mailbridge",
              info["CFBundleShortVersionString"] as? String == release.version,
              Shell.run("/usr/bin/codesign", ["--verify", "--strict", "--deep", app.path]).ok else {
            throw SetupError("The update is not a valid MailBridge app. Nothing was changed.")
        }
        _ = try fm.replaceItemAt(target, withItemAt: app)
    }

    /// Startet die App neu, sobald dieser Prozess beendet ist
    static func relaunch(_ app: URL) throws {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", "while kill -0 \"$0\" 2>/dev/null; do sleep 0.2; done; exec open \"$1\"", String(getpid()), app.path]
        try p.run()
    }
}

enum Version {
    /// Vergleicht Versionsnummern wie 1.2.0 und 1.10.1 (−1, 0, 1)
    static func compare(_ a: String, _ b: String) -> Int {
        let pa = a.split(separator: ".").map { Int($0) ?? 0 }
        let pb = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(pa.count, pb.count) {
            let x = i < pa.count ? pa[i] : 0, y = i < pb.count ? pb[i] : 0
            if x != y { return x < y ? -1 : 1 }
        }
        return 0
    }
}
