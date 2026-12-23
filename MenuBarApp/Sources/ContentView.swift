import SwiftUI

struct ContentView: View {
    @EnvironmentObject var model: SetupModel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HeaderView(version: model.bundledVersion, available: model.update?.version, note: model.updateNote, busy: model.busy,
                       check: model.checkForUpdates, install: model.installUpdate)
            if model.showsAccountForm {
                AccountFormView().card()
            } else {
                accountsSection
                appsSection
            }
            if let msg = model.message {
                Text(msg)
                    .font(.callout)
                    .fixedSize(horizontal: false, vertical: true)
                    .card()
            }
            footer
        }
        .padding(14)
        .frame(width: 320)
        .background(MenuBarPin())
        // Das Glas liefert das System (Fenster der MenuBarExtra). Die halbdeckende Schicht hält die Schrift lesbar,
        // auch wenn dahinter ein helles oder unruhiges Fenster liegt.
        .background(Color(nsColor: .windowBackgroundColor).opacity(0.5))
        .onAppear { model.refresh() }
        .onDisappear { if !model.busy { model.clearMessages() } }
    }

    private var accountsSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Mail accounts").font(.subheadline.bold())
            VStack(alignment: .leading, spacing: 8) {
                ForEach(model.imapAccounts) { account in
                    let isDefault = account == model.imapAccounts.first
                    Row(state: .ok, title: account.name, detail: isDefault && model.imapAccounts.count > 1 ? "Default sender" : nil) {
                        Menu("Options") {
                            Button("Edit…") { model.editAccount(account) }
                            if !isDefault { Button("Use as Default Sender") { model.makeDefault(account) } }
                            Button("Remove") { model.removeAccount(account) }
                        }
                        .fixedSize()
                        .accessibilityLabel("Options for \(account.name)")
                    }
                    Divider()
                }
                if model.imapAccounts.isEmpty {
                    Row(state: .warning, title: "No account yet", detail: "Needed before your AI app can use mail") {
                        Button("Set Up…") { model.addAccount() }
                            .buttonStyle(.borderedProminent)
                            .accessibilityLabel("Set up mail account")
                    }
                } else {
                    Row(state: nil, title: "Another account") {
                        Button("Set Up…") { model.addAccount() }.accessibilityLabel("Set up another mail account")
                    }
                }
            }
            .card()
        }
        .disabled(model.busy)
    }

    private var appsSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("AI apps").font(.subheadline.bold())
            VStack(alignment: .leading, spacing: 8) {
                if model.claudeInstalled {
                    claudeRow
                    if let old = model.legacyVersion, model.installedExtension != nil {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange).accessibilityHidden(true)
                            Text("Remove the old MailBridge \(old) in Claude: Settings > Extensions. Otherwise all tools show up twice.")
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .font(.caption)
                    }
                    Divider()
                }
                ForEach(model.otherClients, id: \.client.id) { item in
                    Row(state: item.configured ? .ok : .unknown, title: item.client.name) {
                        Button(item.configured ? "Remove" : "Add") {
                            model.toggleClient(item.client, configured: item.configured)
                        }
                        .accessibilityLabel("\(item.configured ? "Remove from" : "Add to") \(item.client.name)")
                    }
                    Divider()
                }
                Row(state: nil, title: "Other app") {
                    Button("Copy Config") { model.copyStandardConfig() }
                        .help("Works with any app that supports local MCP servers")
                }
            }
            .card()
        }
        .disabled(model.busy)
    }

    private var claudeRow: some View {
        Row(state: model.extensionCurrent ? .ok : model.installedExtension == nil ? .unknown : .warning, title: "Claude Desktop") {
            if model.extensionCurrent {
                Menu("Options") {
                    Button("Restart Claude") { model.restartClaude() }
                    Button("Reinstall Extension") { model.installExtension() }
                }
                .fixedSize()
            } else {
                Button(model.installedExtension == nil ? "Add" : "Update") { model.installExtension() }
                    .buttonStyle(.borderedProminent)
            }
        }
    }

    private var footer: some View {
        HStack {
            Toggle("Launch at login", isOn: Binding(
                get: { model.launchAtLogin },
                set: { model.setLaunchAtLogin($0) }
            ))
            .toggleStyle(.checkbox)
            .font(.caption)
            Spacer()
            Button("Quit") { NSApplication.shared.terminate(nil) }
        }
    }
}

extension View {
    /// Gruppe wie in den Systemeinstellungen: etwas deckender als das Glas darunter
    func card() -> some View {
        padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color(nsColor: .controlBackgroundColor).opacity(0.5)))
    }
}

extension Color {
    /// Hilfstext und Beschriftungen. Kräftiger als .secondary, das in dieser Größe zu blass ist.
    static let hint = Color.primary.opacity(0.8)
}

/// Eine Zeile: Statussymbol, Name, Aktion rechts
struct Row<Action: View>: View {
    let state: CheckState?
    let title: String
    var detail: String?
    @ViewBuilder let action: Action

    var body: some View {
        HStack(spacing: 8) {
            if let state {
                Image(systemName: symbol(state)).foregroundStyle(color(state)).accessibilityLabel(label(state))
            }
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.callout).fixedSize(horizontal: false, vertical: true)
                if let detail { Text(detail).font(.caption).foregroundStyle(Color.hint) }
            }
            Spacer()
            action
        }
    }

    private func symbol(_ state: CheckState) -> String {
        switch state {
        case .ok: return "checkmark.circle.fill"
        case .warning: return "exclamationmark.triangle.fill"
        case .error: return "xmark.octagon.fill"
        case .unknown: return "circle.dashed"
        }
    }

    private func label(_ state: CheckState) -> String {
        switch state {
        case .ok: return "Ready"
        case .warning: return "Needs attention"
        case .error: return "Error"
        case .unknown: return "Not set up"
        }
    }

    private func color(_ state: CheckState) -> Color {
        switch state {
        case .ok: return .green
        case .warning: return .orange
        case .error: return .red
        case .unknown: return .secondary
        }
    }
}
