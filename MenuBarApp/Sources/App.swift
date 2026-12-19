import SwiftUI

@main
struct MailBridgeApp: App {
    @StateObject private var model = SetupModel()

    var body: some Scene {
        MenuBarExtra {
            ContentView()
                .environmentObject(model)
        } label: {
            Image(nsImage: model.isReady ? MenuBarIcon.ready : MenuBarIcon.needsSetup)
                .accessibilityLabel("MailBridge")
        }
        .menuBarExtraStyle(.window)
    }
}
