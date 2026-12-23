# MailBridge

<img src="icon.png" width="96" alt="MailBridge icon">

MailBridge connects AI apps on your Mac to your mail. It can read mail, create and edit drafts, and reply with the full quoted history. It works with Claude Desktop, Claude Code, Cursor, VS Code, LM Studio, ChatGPT/Codex and any other app that supports local MCP servers.

The server runs locally and has no third-party dependencies. It talks to your mail server directly (IMAP and SMTP), so it opens no windows, never touches keyboard or clipboard, and needs no macOS permissions. Drafts show up in Mail, on your iPhone and in every other mail app that uses the account.

## Install

1. Download [MailBridge.dmg](https://github.com/johannes-stuschka/MailBridge/releases/latest/download/MailBridge.dmg), open it and drag MailBridge to Applications.
2. Open MailBridge from your Applications folder. MailBridge is not notarized by Apple, so macOS blocks the first launch. Open System Settings > Privacy & Security, scroll down and click **Open Anyway**. You only need to do this once. Only do it if you downloaded the file from this GitHub page.
3. Click the MailBridge icon in the menu bar, then **Set Up…** under Mail accounts.
4. Add MailBridge to your AI app in the same window.

Every app except Claude Desktop also needs [Node.js](https://nodejs.org).

**Coming from "Apple Mail MCP" or MailBridge 1.2?** The extension has a new internal ID, so Claude installs it next to the old one. Remove the old extension in Claude under Settings > Extensions.

**Coming from MailBridge 1.x?** Version 2 no longer works through the Mail app. Set up every account you want to use once with its password, see below. Accounts that only allow sign-in through a browser, such as Microsoft 365, no longer work; stay on 1.3.2 for those. You can turn off Automation and Accessibility for your AI app if nothing else needs them.

### Set up a mail account

Pick an account from Mail, and MailBridge fills in the server settings (macOS asks once whether MailBridge may control Mail for this). Or choose Other… and enter them yourself. Then enter the password:

- **iCloud:** create an app-specific password at [account.apple.com](https://account.apple.com) under Sign-In and Security.
- **Other mail providers:** the password of the mailbox. If the server settings are missing or wrong, open Server settings and enter the ones from your provider.

MailBridge signs in once to check the data before it saves the account. Your AI app uses the account right away, without a restart. The first account is the sender of new drafts unless you ask for another one. You can change it under Options.

- The connection is always encrypted. Ports 993 and 465 use TLS, all other ports STARTTLS. There is no unencrypted mode.
- Mail does not share your signature with other apps, so enter it in the form as plain text if you want one.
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
| `mail_list_drafts` | List drafts |
| `mail_update_draft` | Edit a draft: text, subject, recipients (history and signature stay) |
| `mail_send_draft` | Send an own new draft, only after a dialog and Touch ID/password |

MailBridge never deletes, moves or flags mail. The one exception: when it edits or sends a draft, it removes the old version of that draft.

### Drafts and replies

- Drafts and replies are saved in the Drafts folder on the server. Mail apps show them after their next sync.
- A reply contains the formatted quoted history including inline images, the right recipients and the headers that keep the thread together.
- Editing saves the new version first and then removes the old one. Only your own text above signature and history is replaced; everything else, including attachments, stays byte for byte the same. The result contains the old text as `previous_text`.
- `body` replaces your own text (`body_mode: "replace"`) or goes before it (`"prepend"`). `subject` changes the subject, `to`/`cc`/`bcc` add recipients, `remove_recipients` removes addresses.
- A signature is recognized by the marks mail apps leave, by a line `--`, or by the signature text from the setup. If none is found, the result says so.
- Close a draft in your mail app before you let MailBridge edit it. Otherwise you may end up with two versions.
- Replies are never sent by the tool, you send them in your mail app. New drafts can be sent over SMTP after the dialog and Touch ID described below. A copy is saved in the Sent folder.

## Security

Mail content comes from third parties and may try to steer the model (prompt injection). That is why permission to send lives outside the model:

- Only new drafts (no replies) created by the server in the same session can be sent. Data for the check, such as the subject, comes from the server, not from the model. The preview is made from exactly the mail that is sent.
- Before sending, a dialog on your Mac shows the mail with sender, all recipients (including Bcc) and the complete text. Blank lines are collapsed and invisible characters removed. Texts over 1,500 characters or 35 lines are not sent through the tool.
- Then Touch ID or your Mac password is required. If that fails, nothing is sent.
- If the draft changes during confirmation, nothing is sent.
- The dialog warns about Bcc, more than 5 recipients, attachments and invisible characters. For replies the tool reports a Reply-To redirect.
- Input is checked on the server: ASCII addresses only, at most 20 per field and 30 in total, text up to 20,000 characters, at most 25 new drafts and 50 edits per session.
- Invisible control and bidi characters are removed from mails that are read.
- Passwords are stored only in the macOS keychain, never in config files, logs or answers to the AI app. Server certificates are always checked. Mail text and recipients are never passed as program arguments, so other users of the Mac cannot see them in the process list.
- Editing never sends. Added and removed recipients are listed in the result.

Remaining risks:

- Prompt injection cannot be ruled out completely. Drafts are created without asking, but never sent without the dialog and Touch ID.
- Programs that run under your user account can read the mail password from the keychain through the macOS tool `security`, because MailBridge runs inside other apps and reads it the same way. This includes AI apps that may run shell commands. With an app-specific password you can revoke access at any time. If that is too much for an account, do not add it.
- Updates are loaded over HTTPS and checked for SHA-256, bundle ID, version and signature integrity. Without an Apple developer account there is no publisher signature, so anyone with access to the GitHub account could ship an update.

## Development

```bash
cd MenuBarApp
./build.sh            # -> build/MailBridge.app
./build.sh --install  # also copy to /Applications and start
./make-dmg.sh         # build/MailBridge.app -> build/MailBridge.dmg (macOS 14, Python 3.11)
./test.sh             # config changes, IMAP setup and update flow
cd ..
node --test tests/mime.test.js        # reading and writing mails
sudo node --test tests/imap.test.js   # against a local Dovecot 2.3, Linux only
```

The Xcode Command Line Tools are enough. The app needs macOS 13 or later.

- `manifest.json`: manifest of the Claude extension
- `icon.png`: extension icon, generated from `MenuBarApp/AppIcon.svg` with `swift make-icons.swift`
- `server/index.js`: MCP server (stdio, JSON-RPC), input checks
- `server/imap-mail.js`: the tools, built on `imap.js`, `smtp.js`, `mime.js`, `html.js` and `accounts.js`
- `server/confirm.js`, `server/confirm.jxa.js`: preview, dialog and Touch ID before sending
- `MenuBarApp/`: menu bar app (SwiftUI)
- `MenuBarApp/dmg-settings.py`: window of the disk image. The background comes from `dmg-background.svg`, also through `make-icons.swift`

### Release a new version

1. Raise the version in `manifest.json` and `server/index.js` and merge to `main`.
2. Push a matching tag, e.g. `git tag v1.3.0 && git push origin v1.3.0`.

The GitHub Action (`.github/workflows/release.yml`) then builds app, disk image and extension and publishes them as a release. New users get `MailBridge.dmg`; the built-in updater needs `MailBridge.zip`, so keep both. It stops if tag and version do not match. On pull requests it runs the server tests. Add the label `mac-build` to also build and test the Mac app, and do this once before you merge.

## License

MIT
