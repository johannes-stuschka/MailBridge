import SwiftUI

struct ContentView: View {
    @EnvironmentObject var model: SetupModel
    @State private var showAdvanced = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            Divider()
            statusSection
            Divider()
            setupSection
            Divider()
            otherClientsSection
            Divider()
            permissionSection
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
        .frame(width: 360)
        .background(MenuBarPin())
        .onAppear { model.refresh() }
    }

    private var header: some View {
        HStack {
            Image(systemName: "envelope")
                .font(.title2)
            VStack(alignment: .leading, spacing: 2) {
                Text("MailBridge").font(.headline)
                Text("Server-Version \(model.bundledVersion)").font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            if model.busy { ProgressView().controlSize(.small) }
        }
    }

    private var statusSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            StatusRow(check: model.claude)
            StatusRow(check: model.extensionCheck)
            if model.configEntryPresent || model.installedExtension == nil {
                StatusRow(check: model.configCheck)
            }
            StatusRow(check: model.mailCheck)
        }
    }

    private var setupSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Claude Desktop").font(.subheadline.bold())
            Button(model.installButtonTitle) { model.installExtension() }
                .buttonStyle(.borderedProminent)
                .disabled(model.busy || !model.claudeInstalled)
            HStack {
                Button("Mail testen") { model.testMail() }
                Button("Claude neu starten") { model.restartClaude() }
                    .disabled(!model.claudeInstalled)
            }
            .disabled(model.busy)

            DisclosureGroup("Erweitert", isExpanded: $showAdvanced) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Ohne Erweiterung, über claude_desktop_config.json (braucht Node.js). Nur eine der beiden Varianten nutzen.")
                        .font(.caption).foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    HStack {
                        Button("In Config eintragen") { model.installViaConfig() }
                        Button("Aus Config entfernen") { model.removeConfigEntry() }
                            .disabled(!model.configEntryPresent)
                    }
                }
                .disabled(model.busy)
                .padding(.top, 4)
            }
        }
    }

    private var otherClientsSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Andere KI-Programme").font(.subheadline.bold())
            ForEach(model.otherClients, id: \.client.id) { item in
                HStack {
                    StatusRow(check: Check(state: item.configured ? .ok : .unknown, text: item.client.name))
                    Spacer()
                    Button(item.configured ? "Entfernen" : "Einrichten") {
                        model.toggleClient(item.client, configured: item.configured)
                    }
                    .accessibilityLabel("\(item.client.name) \(item.configured ? "entfernen" : "einrichten")")
                }
            }
            HStack {
                Button("Claude-Code-Befehl kopieren") { model.copyClaudeCodeCommand() }
                Button("Standard-Config kopieren") { model.copyStandardConfig() }
            }
            Text("Braucht Node.js. Die Standard-Config passt für jedes Programm, das lokale MCP-Server unterstützt.")
                .font(.caption).foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .disabled(model.busy)
    }

    private var permissionSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Berechtigungen").font(.subheadline.bold())
            Text("1. Automation: dein KI-Programm (z. B. „Claude“) > „Mail“ einschalten. macOS fragt beim ersten Aufruf.")
                .font(.caption).fixedSize(horizontal: false, vertical: true)
            Text("2. Gerätesteuerung und Datenzugriff (Bedienungshilfen): dein KI-Programm einschalten, für Claude Code zusätzlich „claude.app“. Nötig für Antworten und zum Bearbeiten von Entwürfen. Danach das Programm neu starten.")
                .font(.caption).fixedSize(horizontal: false, vertical: true)
            HStack {
                Button("Automation öffnen") { model.openAutomationSettings() }
                Button("Gerätesteuerung öffnen") { model.openAccessibilitySettings() }
            }
        }
    }

    private var footer: some View {
        HStack {
            Toggle("Bei Anmeldung starten", isOn: Binding(
                get: { model.launchAtLogin },
                set: { model.setLaunchAtLogin($0) }
            ))
            .toggleStyle(.checkbox)
            .font(.caption)
            Spacer()
            Button {
                model.message = nil
                model.refresh()
            } label: {
                Image(systemName: "arrow.clockwise")
            }
            .help("Status aktualisieren")
            Button("Beenden") { NSApplication.shared.terminate(nil) }
        }
    }
}

struct StatusRow: View {
    let check: Check

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: symbol).foregroundStyle(color)
            Text(check.text).font(.callout).fixedSize(horizontal: false, vertical: true)
        }
    }

    private var symbol: String {
        switch check.state {
        case .ok: return "checkmark.circle.fill"
        case .warning: return "exclamationmark.triangle.fill"
        case .error: return "xmark.octagon.fill"
        case .unknown: return "circle.dashed"
        }
    }

    private var color: Color {
        switch check.state {
        case .ok: return .green
        case .warning: return .orange
        case .error: return .red
        case .unknown: return .secondary
        }
    }
}
