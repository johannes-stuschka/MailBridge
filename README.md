# MailBridge

<img src="icon.png" width="96" alt="MailBridge icon">

MailBridge connects AI apps to Apple Mail on your Mac. It can read mail, create and edit drafts, and reply with the full quoted history. It works with Claude Desktop, Claude Code, Cursor, VS Code, LM Studio, ChatGPT/Codex and any other app that supports local MCP servers.

The server runs locally and has no third-party dependencies. There are two ways to connect an account:

- **Mail app** (default): works for every account in Mail without a password. MailBridge talks to Mail through JavaScript for Automation (JXA). Replies and draft edits type into a Mail window, so you cannot use the Mac for a few seconds.
- **IMAP**: MailBridge talks to the mail server directly. Replies and draft edits need no window, keyboard or clipboard, so you can keep working. You set up each account once with its password.

You can mix both. Accounts without IMAP setup keep using the Mail app.

## Install

1. Download [MailBridge.zip](https://github.com/johannes-stuschka/MailBridge/releases/latest/download/MailBridge.zip), unzip it and move `MailBridge.app` to your Applications folder.
2. Open the app. MailBridge is not notarized by Apple, so macOS blocks the first launch. Open System Settings > Privacy & Security, scroll down and click **Open Anyway**. You only need to do this once. Only do it if you downloaded the file from this GitHub page.
3. Click the MailBridge icon in the menu bar and add MailBridge to your AI app.
4. Allow your AI app in System Settings > Privacy & Security:
   - **Automation** > your AI app > Mail. macOS asks on first use. Needed for everything.
   - **Accessibility** (newer macOS versions may use a different name for this section). Needed for replies and for editing drafts, except for IMAP accounts. For Claude Code, also turn on `claude.app`. Restart the AI app afterwards.

Every app except Claude Desktop also needs [Node.js](https://nodejs.org).

**Claude Desktop without the menu bar app:** download [MailBridge.mcpb](https://github.com/johannes-stuschka/MailBridge/releases/latest/download/MailBridge.mcpb) and open it with a double-click.

**Coming from "Apple Mail MCP" or MailBridge 1.2?** The extension has a new internal ID, so Claude installs it next to the old one. Remove the old extension in Claude under Settings > Extensions.

### Set up an IMAP account

Click the MailBridge icon, then **Set Up…** under IMAP accounts. Pick an account from Mail, and MailBridge fills in the server settings. Then enter the password:

- **iCloud:** create an app-specific password at [account.apple.com](https://account.apple.com) under Sign-In and Security.
- **Other mail providers:** the password of the mailbox. If the server settings are missing or wrong, open Server settings and enter the ones from your provider.

MailBridge signs in once to check the data before it saves the account. Your AI app uses the account right away, without a restart. The first account is the sender of new drafts unless you ask for another one. You can change it under Options.

- The connection is always encrypted. Ports 993 and 465 use TLS, all other ports STARTTLS. There is no unencrypted mode.
- Mail does not give scripts your signature, so enter it in the form as plain text.
- Accounts that only allow sign-in through a browser (OAuth), such as Microsoft 365, are not supported. Gmail needs an app password.

### Updates

The app asks GitHub for a new version at launch and once a day, and installs it when you click Update. You can also click Check for Updates at the top of the window. Afterwards, click Update next to Claude Desktop as well. All other apps get the new server automatically after a restart.

## Tools

| Tool | Purpose |
|---|---|
| `mail_list_accounts` | List accounts |
| `mail_list_mailboxes` | List mailboxes with unread counts |
| `mail_list_messages` | Newest mails (without `account`: inboxes of all accounts) |
| `mail_search` | Search subject and/or sender |
| `mail_get_message` | Read a complete mail |
| `mail_create_draft` | Create a draft, reply or reply-all (does not send) |
| `mail_list_drafts` | List open draft windows and saved drafts |
| `mail_update_draft` | Edit a draft: text, subject, recipients (history and signature stay) |
| `mail_send_draft` | Send an own new draft, only after a dialog and Touch ID/password |

MailBridge never deletes, moves or flags mail. The one exception: when it edits or sends an IMAP draft, it removes the old version of that draft.

### IMAP accounts

- Drafts and replies are saved in the Drafts folder on the server. Mail, iPhone and webmail show them after their next sync. If Mail is running, MailBridge asks it to sync in the background.
- A reply contains the formatted quoted history including inline images, the right recipients and the headers that keep the thread together.
- Editing saves the new version first and then removes the old one. Only your own text above signature and history is replaced; everything else, including attachments, stays byte for byte the same. The result contains the old text as `previous_text`.
- A signature is recognized by the marks mail apps leave, by a line `--`, or by the signature text from the setup. If none is found, the result says so.
- If a window with the same subject is open in Mail, MailBridge changes nothing and says so.
- Mails can be sent over SMTP after the same dialog and Touch ID as below. A copy is saved in the Sent folder.

### Replies in the Mail app

With `reply_to_id` (and `reply_all: true` for everyone), MailBridge uses Mail's own reply function. Mail sets recipients and subject and adds the complete formatted history, just like the Reply button. The new text is pasted at the top and the clipboard is restored afterwards.

- Without the Accessibility permission the reply window still opens, and the text is on the clipboard.
- Replies are never sent by the tool. Mail does not reveal the text of such a reply to scripts, so the send dialog could not check it. You send them in Mail.

### Editing drafts in the Mail app

`mail_list_drafts` returns open draft windows (`draft_id`) and saved drafts (`saved_draft_id`). `mail_update_draft` changes one of them:

- `body` replaces your own text above the history (`body_mode: "replace"`) or goes before it (`"prepend"`). Quoted history, forwarded mail and signature stay unchanged.
- `subject` changes the subject, `to`/`cc`/`bcc` add recipients, `remove_recipients` removes addresses.
- Saved drafts are opened in Mail for a moment, saved and closed again. They get a new `saved_draft_id`. Drafts without a subject, or with a window already open, are rejected.
- The Mac must be unlocked because the draft window comes to the front for about ten seconds. Do not use mouse or keyboard during that time.

How it works: Mail does not give scripts the text of replies, and setting the text by script would delete the history. MailBridge therefore reads the text through Accessibility (select and copy in the draft window), separates your text from the history (at lines like "On … wrote:"), selects exactly your text line by line and pastes the new one. If the selection does not match exactly, it stops before changing anything. A signature is deselected for a moment and then restored. Finally it checks that history and signature are still identical and reports this as `quote_intact`.

Mail is supported in English and German. Editing has only been tested with Mail in German.

## Security

Mail content comes from third parties and may try to steer the model (prompt injection). That is why permission to send lives outside the model:

- Only new drafts (no replies) created by the server in the same session can be sent. Data for the check, such as the subject, comes from the server, not from the model. In the Mail app, sending through the tool is blocked after a text change with `mail_update_draft`, because Mail would still report the old text and the preview would be wrong. For IMAP accounts the preview is made from exactly the mail that is sent.
- Before sending, Mail shows a dialog with sender, all recipients (including Bcc) and the complete text. Blank lines are collapsed and invisible characters removed. Texts over 1,500 characters or 35 lines are not sent through the tool.
- Then Touch ID or your Mac password is required. If that fails, nothing is sent.
- If the recipients or text change during confirmation, nothing is sent.
- The dialog warns about non-ASCII addresses, Bcc, more than 5 recipients, attachments and invisible characters. For replies the tool reports a Reply-To redirect.
- Input is checked on the server: ASCII addresses only, at most 20 per field and 30 in total, text up to 20,000 characters, at most 25 new drafts and 50 edits per session.
- Invisible control and bidi characters are removed from mails that are read.
- IMAP passwords are stored only in the macOS keychain, never in config files, logs or answers to the AI app. Server certificates are always checked. Mail text and recipients are never passed as program arguments, so other users of the Mac cannot see them in the process list.
- Editing never sends. Added and removed recipients are listed in the result.

Remaining risks:

- Prompt injection cannot be ruled out completely. Drafts are created without asking, but never sent without the dialog and Touch ID.
- Programs that run under your user account can read the IMAP password from the keychain through the macOS tool `security`, because MailBridge runs inside other apps and reads it the same way. This includes AI apps that may run shell commands. With an app-specific password you can revoke access at any time. If that is too much for an account, leave it on the Mail app.
- If you change a draft by hand in Mail, the send preview may still show the old text. Read the draft window before you confirm.
- Updates are loaded over HTTPS and checked for SHA-256, bundle ID, version and signature integrity. Without an Apple developer account there is no publisher signature, so anyone with access to the GitHub account could ship an update.

## Development

```bash
cd MenuBarApp
./build.sh            # -> build/MailBridge.app
./build.sh --install  # also copy to /Applications and start
./test.sh             # config changes, IMAP setup and update flow
cd ..
node --test tests/mime.test.js        # reading and writing mails
sudo node --test tests/imap.test.js   # against a local Dovecot 2.3, Linux only
```

The Xcode Command Line Tools are enough. The app needs macOS 13 or later.

- `manifest.json`: manifest of the Claude extension
- `icon.png`: extension icon, generated from `MenuBarApp/AppIcon.svg` with `swift make-icons.swift`
- `server/index.js`: MCP server (stdio, JSON-RPC), input checks
- `server/imap-mail.js`: the same tools for IMAP accounts, built on `imap.js`, `smtp.js`, `mime.js`, `html.js` and `accounts.js`
- `server/mail.jxa.js`: access to Apple Mail, replies, draft editing, dialog, Touch ID
- `MenuBarApp/`: menu bar app (SwiftUI)

### Release a new version

1. Raise the version in `manifest.json` and `server/index.js` and merge to `main`.
2. Push a matching tag, e.g. `git tag v1.3.0 && git push origin v1.3.0`.

The GitHub Action (`.github/workflows/release.yml`) then builds app and extension and publishes them as a release. It stops if tag and version do not match. On pull requests it only builds and tests.

## License

MIT
