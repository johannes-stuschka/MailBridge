import SwiftUI

/// Formular für ein IMAP-Konto. Meist genügt das Passwort, den Rest liefert Mail.
struct AccountFormView: View {
    @EnvironmentObject var model: SetupModel

    private var account: Binding<ImapAccount> { $model.form.account }
    private var isNew: Bool { model.form.original == nil }
    private var isOther: Bool { isNew && !model.form.candidates.contains { $0.id == model.form.account.id } }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(isNew ? "Set up mail account" : model.form.account.name).font(.subheadline.bold())
            if isNew, !model.form.candidates.isEmpty {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Account").font(.caption).foregroundStyle(Color.hint)
                    Picker("Account", selection: Binding(
                        get: { isOther ? "" : model.form.account.id },
                        set: { id in
                            model.form.account = model.form.candidates.first { $0.id == id } ?? ImapAccount()
                            // Sonst ginge das Passwort des einen Kontos an den Server des anderen
                            model.form.password = ""
                        }
                    )) {
                        ForEach(model.form.candidates) { Text($0.name).tag($0.id) }
                        Divider()
                        Text("Other…").tag("")
                    }
                    .labelsHidden()
                }
            }
            if isOther { field("Email", text: account.email) }
            VStack(alignment: .leading, spacing: 3) {
                Text(model.form.account.isICloud ? "App-specific password" : "Password").font(.caption).foregroundStyle(Color.hint)
                SecureField("Password", text: $model.form.password, prompt: Text(isNew ? "" : "Unchanged")).labelsHidden()
                if model.form.account.isICloud {
                    Text("iCloud needs its own password for MailBridge. Create it under Sign-In and Security > App-Specific Passwords.")
                        .font(.caption).foregroundStyle(Color.hint)
                        .fixedSize(horizontal: false, vertical: true)
                    // Unterstrichen statt farbig: lesbar bei jeder Akzentfarbe, hell wie dunkel
                    Link(destination: Paths.appPasswordPage) {
                        Text("Open account.apple.com").underline() + Text(" ↗")
                    }
                    .font(.callout).foregroundStyle(.primary)
                    .accessibilityLabel("Open account.apple.com")
                } else {
                    Text("The password of this mailbox from your mail provider.").font(.caption).foregroundStyle(Color.hint)
                }
            }
            field("Your name", text: account.sender)
            VStack(alignment: .leading, spacing: 3) {
                Text("Signature (optional)").font(.caption).foregroundStyle(Color.hint)
                TextEditor(text: Binding(get: { model.form.account.signature ?? "" }, set: { model.form.account.signature = $0 }))
                    .font(.callout)
                    .frame(height: 54)
                    .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color.secondary.opacity(0.3)))
                    .accessibilityLabel("Signature")
                Text("Plain text. Mail does not share its own signatures with other apps. You can add this later.")
                    .font(.caption).foregroundStyle(Color.hint)
                    .fixedSize(horizontal: false, vertical: true)
            }
            DisclosureGroup("Server settings", isExpanded: $model.form.showsServers) {
                VStack(alignment: .leading, spacing: 10) {
                    server("IMAP server", account.imap)
                    server("SMTP server (only for sending)", account.smtp)
                }
                .padding(.top, 6)
            }
            .disclosureGroupStyle(FullRowDisclosure())
            .font(.callout)
            HStack {
                Spacer()
                Button("Cancel") { model.closeForm() }.keyboardShortcut(.cancelAction)
                Button("Sign In and Save") { model.saveAccount() }.keyboardShortcut(.defaultAction)
            }
        }
        .textFieldStyle(.roundedBorder)
        .disabled(model.busy)
    }

    private func field(_ label: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption).foregroundStyle(Color.hint)
            TextField(label, text: text, prompt: Text("")).labelsHidden()
        }
    }

    private func server(_ label: String, _ value: Binding<MailServer>) -> some View {
        // Port als Text: ein noch leerer Port soll nicht als 0 erscheinen
        let port = Binding(
            get: { value.wrappedValue.port == 0 ? "" : String(value.wrappedValue.port) },
            set: { value.wrappedValue.port = Int($0.filter(\.isNumber).prefix(5)) ?? 0 }
        )
        return VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption).foregroundStyle(Color.hint)
            VStack(spacing: 6) {
                HStack(spacing: 6) {
                    TextField(label, text: value.host, prompt: Text("Server")).labelsHidden()
                    TextField("\(label) port", text: port, prompt: Text("Port")).labelsHidden().frame(width: 58)
                }
                TextField("\(label) user name", text: value.username, prompt: Text("User name")).labelsHidden()
            }
        }
    }
}

/// Klappt beim Klick auf die ganze Zeile auf. Beim Systemstil reagiert auf dem Mac nur der Pfeil.
struct FullRowDisclosure: DisclosureGroupStyle {
    func makeBody(configuration: Configuration) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { configuration.isExpanded.toggle() } label: {
                HStack(spacing: 5) {
                    Image(systemName: "chevron.right")
                        .font(.caption2.bold())
                        .rotationEffect(.degrees(configuration.isExpanded ? 90 : 0))
                        .frame(width: 10)
                        .accessibilityHidden(true)
                    configuration.label
                    Spacer(minLength: 0)
                }
                .padding(.vertical, 3)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(configuration.isExpanded ? "Expanded" : "Collapsed")
            if configuration.isExpanded { configuration.content }
        }
    }
}
