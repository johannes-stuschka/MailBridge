import AppKit

/// Einfarbige Fassung des App-Icons für die Menüleiste: Umschlag, darunter zwei Pfeile. Punkt = noch nicht eingerichtet.
enum MenuBarIcon {
    static let ready = make(dot: false)
    static let needsSetup = make(dot: true)

    private static func make(dot: Bool) -> NSImage {
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: true) { _ in
            NSColor.black.set()
            NSBezierPath(roundedRect: NSRect(x: 2, y: 0.8, width: 14, height: 8.4), xRadius: 1.8, yRadius: 1.8).fill()
            stroke([(3.2, 2.3), (9, 6.1), (14.8, 2.3)], width: 1.3, operation: .destinationOut)
            stroke([(3, 11.9), (15, 11.9)], width: 1.3)
            stroke([(13.4, 10.4), (15, 11.9), (13.4, 13.4)], width: 1.3)
            stroke([(15, 15.4), (3, 15.4)], width: 1.3)
            stroke([(4.6, 13.9), (3, 15.4), (4.6, 16.9)], width: 1.3)
            if dot {
                NSGraphicsContext.current?.compositingOperation = .destinationOut
                NSBezierPath(ovalIn: NSRect(x: 11.6, y: -0.8, width: 7.2, height: 7.2)).fill()
                NSGraphicsContext.current?.compositingOperation = .sourceOver
                NSBezierPath(ovalIn: NSRect(x: 12.8, y: 0.4, width: 4.8, height: 4.8)).fill()
            }
            return true
        }
        image.isTemplate = true
        return image
    }

    private static func stroke(_ points: [(Double, Double)], width: Double, operation: NSCompositingOperation = .sourceOver) {
        let path = NSBezierPath()
        path.lineWidth = width
        path.lineCapStyle = .round
        path.lineJoinStyle = .round
        path.move(to: NSPoint(x: points[0].0, y: points[0].1))
        points.dropFirst().forEach { path.line(to: NSPoint(x: $0.0, y: $0.1)) }
        NSGraphicsContext.current?.compositingOperation = operation
        path.stroke()
        NSGraphicsContext.current?.compositingOperation = .sourceOver
    }
}
