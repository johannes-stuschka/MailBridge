# MailBridge

Lokaler MCP-Server für Claude Desktop, Cursor, VS Code, LM Studio, ChatGPT/Codex und andere Programme mit lokaler MCP-Unterstützung, der Apple Mail auf dem Mac liest, Entwürfe anlegt und auf Mails antwortet. Er kommt ohne Fremdabhängigkeiten, Passwort oder Netzwerkzugriff aus und greift über JavaScript for Automation (JXA) direkt auf die Mail-App zu.

## Einrichtung: so funktioniert es

**Am einfachsten mit der Menüleisten-App** (`MenuBarApp/`, siehe unten): Sie installiert den Server in Claude Desktop, zeigt den Status und öffnet die nötigen Systemeinstellungen. Von Hand geht es so:

1. **Installieren:** Die `.mcpb` aus den [Releases](https://github.com/johannes-stuschka/apple-mail-mcp/releases/latest) herunterladen und per Doppelklick in Claude Desktop öffnen, dann die Installation bestätigen.
2. **Mail-Zugriff erlauben:** Beim ersten Aufruf fragt macOS, ob Claude die Mail-App steuern darf. Mit „OK“ bestätigen. Wurde das abgelehnt: Systemeinstellungen > Datenschutz & Sicherheit > Automation > Claude > Mail einschalten.
3. **Antworten erlauben:** Damit das Tool den Antworttext ins Antwortfenster einfügen kann: Systemeinstellungen > Datenschutz & Sicherheit > **Gerätesteuerung und Datenzugriff** (in älteren macOS-Versionen „Bedienungshilfen“) öffnen und **Claude** einschalten. Wer den Server aus Claude Code nutzt, schaltet zusätzlich **claude.app** ein. Fehlt der Eintrag, über „+“ hinzufügen. Greift es nicht sofort, Claude einmal neu starten.
4. **Senden mit Touch ID:** Neue Mails sendet das Tool nur nach einem Bestätigungsdialog und Touch ID bzw. Mac-Passwort. Antworten sendest du selbst im Antwortfenster in Mail.

Ohne Schritt 3 öffnet sich das Antwortfenster trotzdem mit dem vollständigen Verlauf, der Text liegt dann in der Zwischenablage und wird mit ⌘V eingefügt.

## Funktionen

| Tool | Zweck |
|---|---|
| `mail_list_accounts` | Konten auflisten |
| `mail_list_mailboxes` | Postfächer mit Anzahl ungelesener Mails |
| `mail_list_messages` | Neueste Mails (ohne `account`: Posteingänge aller Konten) |
| `mail_search` | Suche in Betreff und/oder Absender |
| `mail_get_message` | Mail vollständig lesen |
| `mail_create_draft` | Neuen Entwurf, Antwort oder „Allen antworten“ anlegen (sendet nicht) |
| `mail_list_drafts` | Offene Entwurfsfenster und gespeicherte Entwürfe auflisten |
| `mail_update_draft` | Entwurf bearbeiten: Text, Betreff, Empfänger (Verlauf und Signatur bleiben) |
| `mail_send_draft` | Eigenen neuen Entwurf senden, nur nach Dialog und Touch ID/Passwort |

Das Tool löscht, verschiebt und markiert nichts.

## Antworten (AW:)

Mit `reply_to_id` (und `reply_all: true` für „Allen antworten“) nutzt das Tool Mails eigene Antworten-Funktion. Mail setzt Empfänger und Betreff und hängt den kompletten bisherigen Verlauf mit Formatierung an, genau wie beim Klick auf „Antworten“. Der neue Text wird oben per Einfügen (⌘V) eingesetzt, danach wird die Zwischenablage wiederhergestellt.

- Dafür braucht Claude die Berechtigung unter Systemeinstellungen > Datenschutz & Sicherheit > Gerätesteuerung und Datenzugriff (in älteren macOS-Versionen „Bedienungshilfen“): „Claude“ für Claude Desktop, zusätzlich „claude.app“, wenn der Server aus Claude Code genutzt wird. Fehlt sie, öffnet sich das Antwortfenster trotzdem und der Text liegt in der Zwischenablage.
- Antworten werden nie über das Tool gesendet: Mail gibt den Text einer solchen Antwort per Skript nicht heraus, der Sendedialog könnte ihn also nicht prüfen. Gesendet wird im Antwortfenster in Mail.

## Entwürfe bearbeiten

`mail_list_drafts` liefert offene Entwurfsfenster (`draft_id`) und gespeicherte Entwürfe aus dem Postfach „Entwürfe“ (`saved_draft_id`). `mail_update_draft` ändert einen davon:

- `body` ersetzt den eigenen Text oberhalb des Verlaufs (`body_mode: "replace"`) oder setzt neuen Text davor (`"prepend"`). Zitierter Verlauf, weitergeleitete Mail und die Mail-Signatur bleiben unverändert.
- `subject` ändert den Betreff, `to`/`cc`/`bcc` fügen Empfänger hinzu, `remove_recipients` entfernt Adressen.
- Gespeicherte Entwürfe werden dafür kurz in Mail geöffnet, gesichert und wieder geschlossen. Danach haben sie eine neue `saved_draft_id`. Entwürfe ohne Betreff oder mit schon offenem Fenster lehnt das Tool ab.
- Der Mac muss entsperrt sein, weil das Entwurfsfenster kurz in den Vordergrund kommt. Maus und Tastatur so lange nicht benutzen.

So funktioniert der Text-Austausch: Mail gibt den Text von Antworten per Skript nicht heraus, und per Skript gesetzter Text löscht den Verlauf. Darum liest das Tool den Text über die Bedienungshilfen (Markieren und Kopieren im Entwurfsfenster), trennt eigenen Text und Verlauf (an Zeilen wie „Am … schrieb …:“), markiert zeilenweise genau den eigenen Text und fügt den neuen ein. Passt die Markierung nicht exakt, bricht es ab, bevor etwas verändert wird. Danach prüft es, ob Verlauf und Signatur noch identisch sind, und meldet das im Ergebnis (`quote_intact`). Die Zwischenablage wird wiederhergestellt. Eine Signatur wird über das Auswahlfeld „Signatur“ kurz abgewählt und danach wieder eingesetzt, damit sie nicht als eigener Text gilt.

Voraussetzung ist dieselbe Berechtigung wie für Antworten (Gerätesteuerung und Datenzugriff). Während der Bearbeitung kurz nicht tippen, weil das Tool im Mail-Fenster Tasten drückt.

## Menüleisten-App

`MenuBarApp/` enthält eine kleine SwiftUI-App (macOS 13+), die als Briefumschlag-Symbol in der Menüleiste sitzt:

- Status: Claude Desktop installiert/gestartet, Erweiterung installiert und Version, Eintrag in `claude_desktop_config.json`, Mail-Test.
- „In Claude Desktop installieren/aktualisieren“: packt den mitgelieferten Server als `.mcpb` und öffnet ihn mit Claude Desktop (dort Installation bestätigen).
- Erweitert: Einrichtung ohne Erweiterung über `claude_desktop_config.json` (braucht Node.js, legt vorher `claude_desktop_config.json.bak` an).
- Andere KI-Programme: trägt den Server bei installiertem Cursor (`~/.cursor/mcp.json`), VS Code (`~/Library/Application Support/Code/User/mcp.json`), LM Studio (`~/.lmstudio/mcp.json`) und ChatGPT/Codex (`~/.codex/config.toml`) ein oder aus, jeweils mit Sicherung als `.bak`. Für Claude Code und alle übrigen lässt sich Befehl bzw. Standard-Config kopieren. Braucht Node.js.
- Knöpfe für Automation und Gerätesteuerung in den Systemeinstellungen, Claude neu starten, beim Anmelden starten.

Bauen (Xcode Command Line Tools reichen):

```bash
cd MenuBarApp
./build.sh            # -> build/MailBridge.app
./build.sh --install  # zusätzlich nach /Applications kopieren und starten
```

Ob das KI-Programm selbst die Berechtigungen hat, kann die App nicht auslesen (macOS gibt das nur für die eigene App heraus). „Mail testen“ prüft mit der Berechtigung der App, ob Mail per Skript erreichbar ist.

Test der Config-Änderungen: `./test.sh` in `MenuBarApp/`.

## Sicherheitsmodell

Mail-Inhalte stammen von Dritten und können versuchen, das Modell zu steuern (Prompt-Injection). Deshalb liegt die Sendefreigabe außerhalb des Modells:

- Gesendet werden nur neue Entwürfe (keine Antworten), die der Server in derselben Sitzung angelegt hat. Prüfdaten wie der Betreff kommen vom Server, nicht vom Modell. Nach einer Textänderung mit `mail_update_draft` ist das Senden über das Tool gesperrt: Mail meldet Skripten dann noch den alten Text, die Vorschau wäre falsch.
- Vor dem Senden zeigt Mail einen Dialog mit Absender, allen Empfängern (inkl. Bcc) und dem vollständigen Text. Leerzeilen-Blöcke werden zusammengefasst und unsichtbare Zeichen entfernt. Texte über 1.500 Zeichen oder 35 Zeilen werden nicht über das Tool gesendet.
- Danach ist Touch ID oder das Mac-Passwort nötig. Schlägt die Abfrage fehl, wird nicht gesendet (fail closed).
- Wird der Entwurf während der Bestätigung verändert, wird nicht gesendet.
- Warnungen im Dialog: Adressen mit Nicht-ASCII-Zeichen, Bcc, mehr als 5 Empfänger, Anhänge, unsichtbare Zeichen. Bei Antworten meldet das Tool eine Reply-To-Umleitung im Ergebnis.
- Eingaben werden am Server geprüft: nur ASCII-Adressen, max. 20 pro Feld und 30 insgesamt, Text bis 20.000 Zeichen, max. 25 Entwürfe pro Sitzung.
- Aus gelesenen Mails werden unsichtbare Steuerzeichen und Bidi-Zeichen entfernt.
- Bearbeiten sendet nie. Hinzugefügte und entfernte Empfänger stehen im Ergebnis (`recipients_added`, `recipients_removed`), max. 50 Bearbeitungen pro Sitzung. Aktionen mit Fenstern, Tastatur und Zwischenablage laufen nacheinander.

Restrisiko: Prompt-Injection lässt sich nicht vollständig verhindern; Entwürfe entstehen ohne Rückfrage, werden aber nie ohne Dialog und Touch ID gesendet.

## Installation

```bash
npx @anthropic-ai/mcpb pack . mailbridge.mcpb
```

Oder die fertige `.mcpb` aus den [Releases](https://github.com/johannes-stuschka/apple-mail-mcp/releases) laden. Die `.mcpb`-Datei per Doppelklick in Claude Desktop installieren. Beim ersten Aufruf fragt macOS, ob Claude die Mail-App steuern darf.

## Aufbau

- `manifest.json`: MCPB-Manifest
- `server/index.js`: MCP-Server (stdio, JSON-RPC), Eingabeprüfung, Entwurfsliste
- `server/mail.jxa.js`: Zugriff auf Apple Mail per JXA, Antworten, Entwürfe bearbeiten, Dialog, Touch ID
- `MenuBarApp/`: Menüleisten-App zum Einrichten (SwiftUI, `build.sh`)

Voraussetzungen: macOS, Apple Mail mit eingerichteten Konten, Claude Desktop.

## Lizenz

MIT
