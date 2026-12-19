import SwiftUI

@main
struct MailBridgeApp: App {
    @StateObject private var model = SetupModel()

    var body: some Scene {
        MenuBarExtra("MailBridge", systemImage: model.menuBarSymbol) {
            ContentView()
                .environmentObject(model)
        }
        .menuBarExtraStyle(.window)
    }
}
