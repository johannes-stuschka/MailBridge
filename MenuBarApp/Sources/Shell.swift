import Foundation

struct ShellResult: Sendable {
    let status: Int32
    let stdout: String
    let stderr: String
    var ok: Bool { status == 0 }
}

/// Threadsicherer Puffer fuer die Ausgabe eines Prozesses
final class DataBox: @unchecked Sendable {
    private var data = Data()
    private let lock = NSLock()
    func set(_ d: Data) { lock.lock(); data = d; lock.unlock() }
    func get() -> Data { lock.lock(); defer { lock.unlock() }; return data }
}

enum Shell {
    /// Fuehrt ein Programm synchron aus (nur aus Hintergrund-Tasks aufrufen).
    static func run(_ launchPath: String, _ args: [String], timeout: TimeInterval = 60, input: String? = nil) -> ShellResult {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: launchPath)
        p.arguments = args
        let out = Pipe(), err = Pipe()
        p.standardOutput = out
        p.standardError = err
        let stdin = input.map { _ in Pipe() }
        if let stdin { p.standardInput = stdin }
        do { try p.run() } catch {
            return ShellResult(status: -1, stdout: "", stderr: error.localizedDescription)
        }
        if let stdin, let input {
            // Beendet sich das Programm vor dem Lesen, darf das die App nicht mitreißen (SIGPIPE)
            _ = fcntl(stdin.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
            try? stdin.fileHandleForWriting.write(contentsOf: Data(input.utf8))
            try? stdin.fileHandleForWriting.close()
        }
        // Ausgabe parallel lesen, damit volle Pipes den Prozess nicht blockieren
        let outBox = DataBox(), errBox = DataBox()
        let group = DispatchGroup()
        let outHandle = out.fileHandleForReading, errHandle = err.fileHandleForReading
        group.enter()
        DispatchQueue.global().async { outBox.set(outHandle.readDataToEndOfFile()); group.leave() }
        group.enter()
        DispatchQueue.global().async { errBox.set(errHandle.readDataToEndOfFile()); group.leave() }
        let deadline = Date().addingTimeInterval(timeout)
        while p.isRunning && Date() < deadline { Thread.sleep(forTimeInterval: 0.1) }
        if p.isRunning {
            p.terminate()
            group.wait()
            return ShellResult(status: -2, stdout: "", stderr: "Timed out")
        }
        group.wait()
        return ShellResult(
            status: p.terminationStatus,
            stdout: String(decoding: outBox.get(), as: UTF8.self),
            stderr: String(decoding: errBox.get(), as: UTF8.self)
        )
    }

    /// Pfad zu node: feste Orte, sonst Login-Shell (Claude Desktop sieht den PATH der Shell nicht).
    static func findNode() -> String? {
        let fixed = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"]
        if let hit = fixed.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) { return hit }
        let r = run("/bin/zsh", ["-lc", "command -v node"], timeout: 10)
        let path = r.stdout.trimmingCharacters(in: .whitespacesAndNewlines)
        return r.ok && path.hasPrefix("/") && FileManager.default.isExecutableFile(atPath: path) ? path : nil
    }
}
