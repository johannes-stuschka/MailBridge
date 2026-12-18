import SwiftUI

@main
struct AppleMailMCPApp: App {
    @StateObject private var model = SetupModel()

    var body: some Scene {
        MenuBarExtra {
            ContentView()
                .environmentObject(model)
        } label: {
            Image(systemName: model.menuBarSymbol)
        }
        .menuBarExtraStyle(.window)
    }
}
