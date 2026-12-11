# Apple Mail MCP

Lokaler MCP-Server für Claude Desktop, der Apple Mail auf dem Mac liest und Entwürfe anlegt. Er kommt ohne Fremdabhängigkeiten, Passwort oder Netzwerkzugriff aus und greift über JavaScript for Automation (JXA) direkt auf die Mail-App zu.

## Funktionen

| Tool | Zweck |
|---|---|
| `mail_list_accounts` | Konten auflisten |
| `mail_list_mailboxes` | Postfächer mit Anzahl ungelesener Mails |
| `mail_list_messages` | Neueste Mails (ohne `account`: Posteingänge aller Konten) |
| `mail_search` | Suche in Betreff und/oder Absender |
| `mail_get_message` | Mail vollständig lesen |
| `mail_create_draft` | Neuen Entwurf oder Antwort anlegen (sendet nicht) |
| `mail_send_draft` | Eigenen Entwurf senden, nur nach Dialog und Touch ID/Passwort |

Das Tool löscht, verschiebt und markiert nichts.

## Sicherheitsmodell

Mail-Inhalte stammen von Dritten und können versuchen, das Modell zu steuern (Prompt-Injection). Deshalb liegt die Sendefreigabe außerhalb des Modells:

- Gesendet werden nur Entwürfe, die der Server in derselben Sitzung angelegt hat. Prüfdaten wie Betreff und Zitat kommen vom Server, nicht vom Modell.
- Vor dem Senden zeigt Mail einen Dialog mit Absender, allen Empfängern (inkl. Bcc) und dem vollständigen Text. Leerzeilen-Blöcke werden zusammengefasst und unsichtbare Zeichen entfernt. Texte über 1.500 Zeichen oder 35 Zeilen werden nicht über das Tool gesendet.
- Danach ist Touch ID oder das Mac-Passwort nötig. Schlägt die Abfrage fehl, wird nicht gesendet (fail closed).
- Wird der Entwurf während der Bestätigung verändert, wird nicht gesendet.
- Warnungen im Dialog: Reply-To-Umleitung, Adressen mit Nicht-ASCII-Zeichen, Bcc, mehr als 5 Empfänger, Anhänge, unsichtbare Zeichen.
- Eingaben werden am Server geprüft: nur ASCII-Adressen, max. 20 pro Feld und 30 insgesamt, Text bis 20.000 Zeichen, max. 25 Entwürfe pro Sitzung.
- Aus gelesenen Mails werden unsichtbare Steuerzeichen und Bidi-Zeichen entfernt.

Restrisiko: Prompt-Injection lässt sich nicht vollständig verhindern; Entwürfe entstehen ohne Rückfrage, werden aber nie ohne Dialog und Touch ID gesendet.

## Installation

```bash
npx @anthropic-ai/mcpb pack . apple-mail-mcp.mcpb
```

Die `.mcpb`-Datei per Doppelklick in Claude Desktop installieren. Beim ersten Aufruf fragt macOS, ob Claude die Mail-App steuern darf.

## Aufbau

- `manifest.json`: MCPB-Manifest
- `server/index.js`: MCP-Server (stdio, JSON-RPC), Eingabeprüfung, Entwurfsliste
- `server/mail.jxa.js`: Zugriff auf Apple Mail per JXA, Dialog, Touch ID

Voraussetzungen: macOS, Apple Mail mit eingerichteten Konten, Claude Desktop.

## Lizenz

MIT
