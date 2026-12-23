import SwiftUI

struct ContentView: View {
    @EnvironmentObject var model: SetupModel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            if let update = model.update {
                Row(state: nil, title: "Version \(update.version) available") {
                    Button("Update") { model.installUpdate() }
                        .buttonStyle(.borderedProminent)
                        .disabled(model.busy)
                        .accessibilityLabel("Update MailBridge")
                }
            }
            Divider()
            if model.showsAccountForm {
                AccountFormView()
            } else {
                appsSection
                Divider()
                mailSection
                Divider()
                imapSection
                Divider()
                permissionSection
            }
            if let msg = model.message {
                Text(msg)
                    .font(.callout)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 6).fill(Color.secondary.opacity(0.12)))
            }
            Divider()
            footer
        }
        .padding(14)
        .frame(width: 320)
        .background(MenuBarPin())
        // Deckend: Durch das Glasmaterial der Menüleiste wird die Schrift je nach Fenster dahinter unlesbar
        .background(Color(nsColor: .windowBackgroundColor))
        .onAppear { model.refresh() }
        .onDisappear { if !model.busy { model.message = nil } }
    }

    private var header: some View {
        HStack(spacing: 8) {
            Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 32, height: 32).accessibilityHidden(true)
            Text("MailBridge").font(.headline)
            Text(model.bundledVersion).font(.caption).foregroundStyle(Color.hint)
            Spacer()
            if model.busy { ProgressView().controlSize(.small) }
            if model.update == nil {
                Button("Check for Updates") { model.checkForUpdates() }
                    .controlSize(.small)
                    .disabled(model.busy)
            }
        }
    }

    private var appsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Apps").font(.subheadline.bold())
            if model.claudeInstalled { claudeRow }
            if let old = model.legacyVersion, model.installedExtension != nil {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange).accessibilityHidden(true)
                    Text("Remove the old MailBridge \(old) in Claude: Settings > Extensions. Otherwise all tools show up twice.")
                        .fixedSize(horizontal: false, vertical: true)
                }
                .font(.caption)
            }
            ForEach(model.otherClients, id: \.client.id) { item in
                Row(state: item.configured ? .ok : .unknown, title: item.client.name) {
                    Button(item.configured ? "Remove" : "Add") {
                        model.toggleClient(item.client, configured: item.configured)
                    }
                    .accessibilityLabel("\(item.configured ? "Remove from" : "Add to") \(item.client.name)")
                }
            }
            Row(state: nil, title: "Other app") {
                Button("Copy Config") { model.copyStandardConfig() }
                    .help("Works with any app that supports local MCP servers")
            }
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

    private var mailSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Apple Mail").font(.subheadline.bold())
            Row(state: model.mailCheck.state, title: model.mailCheck.text) {
                Button("Test") { model.testMail() }.disabled(model.busy)
            }
        }
    }

    private var imapSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("IMAP accounts").font(.subheadline.bold())
            Text("Replies and drafts are saved directly on the mail server. You can keep using your Mac meanwhile.")
                .font(.caption).foregroundStyle(Color.hint)
                .fixedSize(horizontal: false, vertical: true)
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
            }
            Row(state: nil, title: model.imapAccounts.isEmpty ? "No account set up" : "Another account") {
                Button("Set Up…") { model.addAccount() }.accessibilityLabel("Set up IMAP account")
            }
        }
        .disabled(model.busy)
    }

    private var permissionSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Permissions").font(.subheadline.bold())
            Text("Turn on your AI app in both, then restart it.")
                .font(.caption).foregroundStyle(Color.hint)
            Row(state: nil, title: "Automation", detail: "Read mail, create drafts") {
                Button("Open") { model.openAutomationSettings() }.accessibilityLabel("Open Automation settings")
            }
            Row(state: nil, title: "Accessibility", detail: "Reply and edit drafts without IMAP") {
                Button("Open") { model.openAccessibilitySettings() }.accessibilityLabel("Open Accessibility settings")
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
