import Foundation

struct MailServer: Codable, Equatable, Sendable {
    var host = ""
    var port = 0
    var username = ""

    /// 993 und 465 sprechen sofort TLS, alle anderen Ports wechseln per STARTTLS dorthin (wie server/imap.js)
    var directTLS: Bool { port == 993 || port == 465 }
}

/// Ein Konto, das MailBridge direkt über den Mailserver nutzt. Das Passwort liegt nur im Schlüsselbund.
struct ImapAccount: Codable, Equatable, Identifiable, Sendable {
    var email = ""
    var name = ""
    var sender = ""
    var signature: String? = ""
    var imap = MailServer()
    var smtp = MailServer()
    var id: String { email.lowercased() }

    var isICloud: Bool { ["icloud.com", "me.com", "mac.com"].contains(domain) }
    private var domain: String { String(email.lowercased().split(separator: "@").last ?? "") }

    /// Ergänzt, was Mail nicht verrät. iCloud: Server laut Apple, support.apple.com/102525
    func completed() -> ImapAccount {
        var a = self
        a.email = email.trimmingCharacters(in: .whitespaces)
        if a.name.isEmpty { a.name = a.email }
        if isICloud {
            a.imap = MailServer(host: "imap.mail.me.com", port: 993, username: String(a.email.split(separator: "@").first ?? ""))
            a.smtp = MailServer(host: "smtp.mail.me.com", port: 587, username: a.email)
            return a
        }
        if a.imap.port == 0 { a.imap.port = 993 }
        if a.imap.username.isEmpty { a.imap.username = a.email }
        if a.smtp.port == 0 { a.smtp.port = 465 }
        if a.smtp.port == 25 { a.smtp.port = 587 }
        if a.smtp.username.isEmpty { a.smtp.username = a.imap.username }
        return a
    }

    /// Erster Eingabefehler, sonst nil
    var problem: String? {
        if email.range(of: #"^[A-Za-z0-9.!#$%&*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z0-9-]+$"#, options: .regularExpression) == nil {
            return "Enter a valid email address."
        }
        for (label, server, required) in [("IMAP", imap, true), ("SMTP", smtp, false)] where required || !server.host.isEmpty {
            if server.host.range(of: #"^[A-Za-z0-9.-]+$"#, options: .regularExpression) == nil { return "Enter the \(label) server." }
            if !(1...65535).contains(server.port) { return "Enter a valid \(label) port." }
            if server.username.isEmpty || server.username.contains(":") { return "Enter a valid \(label) user name." }
        }
        return nil
    }
}

/// Kontodaten für den Server (server/accounts.js liest dieselbe Datei)
enum AccountStore {
    private struct File: Codable {
        var language: String
        var accounts: [ImapAccount]
    }

    static func load(_ url: URL = Paths.accountsFile) throws -> [ImapAccount] {
        guard FileManager.default.fileExists(atPath: url.path) else { return [] }
        return try JSONDecoder().decode(File.self, from: Data(contentsOf: url)).accounts
    }

    /// Zum Ändern: Eine beschädigte Datei wird beiseitegelegt, sonst ließe sich nie wieder ein Konto speichern
    static func loadForChange(_ url: URL = Paths.accountsFile) throws -> [ImapAccount] {
        do { return try load(url) } catch is DecodingError {
            let aside = url.deletingPathExtension().appendingPathExtension("damaged.json")
            try? FileManager.default.removeItem(at: aside)
            try FileManager.default.moveItem(at: url, to: aside)
            return []
        }
    }

    static func save(_ accounts: [ImapAccount], to url: URL = Paths.accountsFile) throws {
        // Sprache der Zeile „Am … schrieb …“ in Antworten
        let language = Locale.preferredLanguages.first?.hasPrefix("de") == true ? "de" : "en"
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .withoutEscapingSlashes]
        let data = try encoder.encode(File(language: language, accounts: accounts))
        let folder = url.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // Zuerst der Ordner: so ist die neue Datei auch vor dem nächsten Schritt für andere Benutzer nicht lesbar
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder.path)
        try data.write(to: url, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    }
}

/// Passwörter im Schlüsselbund. Bewusst über /usr/bin/security: Der Server läuft in fremden Programmen und liest damit,
/// und die App hat ohne Entwicklerkonto nach jedem Update eine neue Signatur. Beides führte sonst zu ständigen Nachfragen.
enum Keychain {
    static let service = "de.stuschka.mailbridge"
    private static let tool = "/usr/bin/security"

    static func save(_ password: String, email: String, service: String = service) throws {
        // Als Base64, damit Sonderzeichen unverändert zurückkommen; über stdin, damit das Passwort nie in der Prozessliste steht
        let value = "b64:" + Data(password.utf8).base64EncodedString()
        let account = email.lowercased()
        _ = Shell.run(tool, ["-i"], timeout: 30, input:
            "add-generic-password -U -s \"\(service)\" -a \"\(account)\" -l \"MailBridge (\(account))\" -w \"\(value)\"\n")
        guard read(email: email, service: service) == password else {
            throw SetupError("The password could not be saved in the macOS keychain.")
        }
    }

    static func read(email: String, service: String = service) -> String? {
        let r = Shell.run(tool, ["find-generic-password", "-s", service, "-a", email.lowercased(), "-w"], timeout: 30)
        let value = r.stdout.trimmingCharacters(in: .whitespacesAndNewlines)
        guard r.ok, value.hasPrefix("b64:"), let data = Data(base64Encoded: String(value.dropFirst(4))) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// true, wenn danach kein Eintrag mehr da ist (44: es gab keinen)
    @discardableResult
    static func delete(email: String, service: String = service) -> Bool {
        let r = Shell.run(tool, ["delete-generic-password", "-s", service, "-a", email.lowercased()], timeout: 30)
        return r.ok || r.status == 44
    }
}

/// Prüft die Anmeldung mit dem curl von macOS, ohne etwas zu lesen oder zu senden.
enum LoginTest {
    static func run(_ account: ImapAccount, password: String) throws {
        try check(account.imap, scheme: "imap", label: "IMAP", password: password)
        if !account.smtp.host.isEmpty { try check(account.smtp, scheme: "smtp", label: "SMTP", password: password) }
    }

    /// Einstellungen für curl über stdin, damit das Passwort nie in der Prozessliste steht
    static func config(_ server: MailServer, scheme: String, password: String) -> String {
        func quoted(_ s: String) -> String {
            "\"" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
        }
        return """
        url = \(quoted("\(scheme)\(server.directTLS ? "s" : "")://\(server.host):\(server.port)/"))
        user = \(quoted(server.username + ":" + password))
        request = \(quoted(scheme == "imap" ? "CAPABILITY" : "NOOP"))
        ssl-reqd
        silent
        show-error
        max-time = 20

        """
    }

    private static func check(_ server: MailServer, scheme: String, label: String, password: String) throws {
        // -q: eigene ~/.curlrc nicht lesen
        let r = Shell.run("/usr/bin/curl", ["-q", "-K", "-"], timeout: 30, input: config(server, scheme: scheme, password: password))
        guard !r.ok else { return }
        let reason: String
        switch r.status {
        case 67: reason = "user name or password was rejected."
        case 6: reason = "server \(server.host) was not found."
        case 7, 28, -2: reason = "no connection to \(server.host) on port \(server.port)."
        case 51, 60: reason = "the certificate does not match \(server.host). Use the server name given by your mail provider."
        case 64: reason = "the server does not offer encryption on port \(server.port)."
        default: reason = r.stderr.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        throw SetupError("\(label): \(reason)")
    }
}
