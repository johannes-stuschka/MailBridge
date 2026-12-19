import SwiftUI

@main
struct AppleMailMCPApp: App {
    @StateObject private var model = SetupModel()

    var body: some Scene {
        MenuBarExtra("Apple Mail MCP", systemImage: model.menuBarSymbol) {
            ContentView()
                .environmentObject(model)
        }
        .menuBarExtraStyle(.window)
    }
}
