import SwiftUI

/// Kopfzeile mit Update-Prüfung. Alle Zustände belegen genau denselben Platz: Die Statuszeile ersetzt die Versionsangabe,
/// der Knopf bleibt gleich groß, und ein langer Fehlertext liegt über dem Inhalt darunter, statt ihn zu verschieben.
struct HeaderView: View {
    let version: String
    /// Version eines verfügbaren Updates
    let available: String?
    /// Meldung zur Prüfung oder zum Update, nil im Ruhezustand
    let note: String?
    let busy: Bool
    let check: () -> Void
    let install: () -> Void
    @State private var showsDetails = false

    private var status: String {
        note ?? available.map { "Update available: \(version) → \($0)" } ?? "Version \(version)"
    }

    var body: some View {
        HStack(spacing: 8) {
            Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 32, height: 32).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 8) {
                    Text("MailBridge").font(.headline)
                    Spacer()
                    ProgressView().controlSize(.small).opacity(busy ? 1 : 0).accessibilityHidden(!busy)
                    if available == nil {
                        Button(action: check) { label("Check for Updates") }.disabled(busy)
                    } else {
                        Button(action: install) { label("Update") }
                            .buttonStyle(.borderedProminent)
                            .disabled(busy)
                            .accessibilityLabel("Update MailBridge")
                    }
                }
                .controlSize(.small)
                .frame(height: 20)
                statusLine.frame(maxWidth: .infinity, alignment: .leading).frame(height: 16)
            }
        }
        // An einer Linie ohne Höhe aufgehängt: so liegt die Karte unter der Kopfzeile und verschiebt nichts
        .overlay(alignment: .bottom) {
            Color.clear.frame(height: 0).overlay(alignment: .top) {
                if showsDetails { details.padding(.top, 6) }
            }
        }
        .zIndex(1)
        .onChange(of: status) { _ in showsDetails = false }
        .onDisappear { showsDetails = false }
    }

    /// Unsichtbar immer mit dem längsten Text, damit der Knopf seine Breite behält
    private func label(_ text: String) -> some View {
        ZStack {
            Text("Check for Updates").hidden()
            Text(text)
        }
    }

    private var statusLine: some View {
        ViewThatFits(in: .horizontal) {
            Text(status).lineLimit(1)
            // Die ganze Zeile ist der Knopf, nicht nur das kleine Wort am Ende
            Button { showsDetails.toggle() } label: {
                HStack(spacing: 6) {
                    Text(status).lineLimit(1).truncationMode(.tail)
                    Text(showsDetails ? "Close" : "Details").underline().foregroundStyle(.primary).fixedSize()
                }
                .frame(maxHeight: .infinity)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .font(.caption)
        .foregroundStyle(Color.hint)
    }

    private var details: some View {
        Text(status)
            .font(.callout)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 6).fill(Color(nsColor: .controlBackgroundColor)).shadow(radius: 6, y: 2))
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.4)))
    }
}
