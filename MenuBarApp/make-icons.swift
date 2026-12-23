// Erzeugt AppIcon.icns und ../icon.png (Claude-Erweiterung) aus AppIcon.svg
// und dmg-background.png samt @2x aus dmg-background.svg.
// Nur nach Änderungen an den SVGs nötig: cd MenuBarApp && swift make-icons.swift
import AppKit

let svg = NSImage(contentsOfFile: "AppIcon.svg")!
func png(_ px: Int) -> Data { png(svg, px, px) }
func png(_ svg: NSImage, _ width: Int, _ height: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSGraphicsContext.current!.imageInterpolation = .high
    svg.draw(in: NSRect(x: 0, y: 0, width: width, height: height))
    NSGraphicsContext.current!.flushGraphics()
    return rep.representation(using: .png, properties: [:])!
}

let set = FileManager.default.temporaryDirectory.appendingPathComponent("AppIcon-\(UUID().uuidString).iconset")
try FileManager.default.createDirectory(at: set, withIntermediateDirectories: true)
// Ohne 16 und 32: macOS setzt so kleine Einzelbilder in einen grauen Rahmen und verkleinert sonst selbst sauber
for size in [128, 256, 512] {
    try png(size).write(to: set.appendingPathComponent("icon_\(size)x\(size).png"))
    try png(size * 2).write(to: set.appendingPathComponent("icon_\(size)x\(size)@2x.png"))
}
let p = try Process.run(URL(fileURLWithPath: "/usr/bin/iconutil"), arguments: ["-c", "icns", set.path, "-o", "AppIcon.icns"])
p.waitUntilExit()
precondition(p.terminationStatus == 0, "iconutil fehlgeschlagen")
try png(512).write(to: URL(fileURLWithPath: "../icon.png"))
try FileManager.default.removeItem(at: set)

let background = NSImage(contentsOfFile: "dmg-background.svg")!
try png(background, 660, 440).write(to: URL(fileURLWithPath: "dmg-background.png"))
try png(background, 1320, 880).write(to: URL(fileURLWithPath: "dmg-background@2x.png"))
