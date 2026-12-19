import AppKit
import SwiftUI

/// Setzt das Fenster direkt unter die Menüleiste, wie die Systemmenüs. MenuBarExtra lässt dort sonst einen Spalt.
struct MenuBarPin: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView { PinView() }
    func updateNSView(_ view: NSView, context: Context) {}

    private final class PinView: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            NotificationCenter.default.removeObserver(self)
            guard let window else { return }
            for name in [NSWindow.didBecomeKeyNotification, NSWindow.didMoveNotification, NSWindow.didResizeNotification] {
                NotificationCenter.default.addObserver(self, selector: #selector(pin), name: name, object: window)
            }
            pin()
        }

        @objc private func pin() {
            guard let window, let screen = window.screen else { return }
            // Bei automatisch ausgeblendeter Menüleiste reicht visibleFrame bis zum oberen Rand
            let top = min(screen.visibleFrame.maxY, screen.frame.maxY - NSStatusBar.system.thickness) - 1
            guard abs(window.frame.maxY - top) > 0.5 else { return }
            window.setFrameTopLeftPoint(NSPoint(x: window.frame.minX, y: top))
        }
    }
}
