# MailBridge

<img src="icon.png" width="96" alt="MailBridge icon">

MailBridge connects AI apps on your Mac to your mail. It can read mail, create and edit drafts, and reply with the full quoted history. It works with Claude Desktop, Claude Code, Cursor, VS Code, LM Studio, ChatGPT/Codex and any other app that supports local MCP servers.

The server runs locally and has no third-party dependencies. It talks to your mail server directly (IMAP and SMTP), so it opens no windows, never touches keyboard or clipboard, and needs no macOS permissions. Drafts show up in Mail, on your iPhone and in every other mail app that uses the account.

## Install

1. Download [MailBridge.dmg](https://github.com/johannes-stuschka/MailBridge/releases/latest/download/MailBridge.dmg), open it and drag MailBridge to Applications.
2. Open MailBridge from your Applications folder and confirm that you want to open it. The app is signed and notarized by Apple.
3. Click the MailBridge icon in the menu bar, then **Set Up…** under Mail accounts. For iCloud you need an [app-specific password](#get-your-app-specific-password-icloud), the next section shows how to get it.
4. Add MailBridge to your AI app in the same window.

Every app except Claude Desktop also needs [Node.js](https://nodejs.org).

**Coming from "Apple Mail MCP" or MailBridge 1.2?** The extension has a new internal ID, so Claude installs it next to the old one. Remove the old extension in Claude under Settings > Extensions.

**Coming from MailBridge 1.x?** Version 2 no longer works through the Mail app. Set up every account you want to use once with its password, see [Set up a mail account](#set-up-a-mail-account). Accounts that only allow sign-in through a browser, such as Microsoft 365, no longer work; stay on 1.3.2 for those. You can turn off Automation and Accessibility for your AI app if nothing else needs them.

## Get your app-specific password (iCloud)

MailBridge cannot sign in to iCloud Mail with your normal Apple Account password. Apple requires a separate password for it, called an **app-specific password**. It is free, takes about two minutes, and you only do it once.

**Create it at Apple**

1. Open **[account.apple.com](https://account.apple.com)** and sign in with your Apple Account: your normal email address and password, then the code Apple sends to your devices.
2. In the **Sign-In and Security** section, select **App-Specific Passwords**.
3. Select **Generate an app-specific password** and follow the steps on the screen. If Apple asks for a name, type `MailBridge`. The name is only a label for you.
4. Apple shows the new password. It looks like `xxxx-xxxx-xxxx-xxxx`. Copy it and leave the page open until MailBridge has accepted it, because you cannot look it up again later.

**Enter it in MailBridge**

5. Click the MailBridge icon in the menu bar, then **Set Up…** under Mail accounts.
6. Choose your iCloud account and paste the password into the **App-specific password** field, including the hyphens.
7. Click **Sign In and Save**. When MailBridge says that the account is set up, you are done. The password is stored in the macOS keychain, so you do not have to write it down.

**If something does not work**

- **You cannot find App-Specific Passwords:** your Apple Account needs two-factor authentication. On your iPhone open Settings, on your Mac open System Settings, then click your name > **Sign-In & Security** and turn on **Two-factor authentication**.
- **"User name or password was rejected":** you probably entered your normal Apple password, or a character is missing. Copy the app-specific password again, or create a new one. Also check that the address is your main iCloud Mail address and not an alias.
- **You closed the page too early or lost the password:** create a new one and remove the old one in the same list.
- **It worked before and suddenly stopped:** changing or resetting your Apple Account password cancels all app-specific passwords. Create a new one, then in MailBridge click **Options** > **Edit…** next to the account and enter it there.
- **You want to take access away again:** remove the password under App-Specific Passwords. MailBridge can no longer sign in from then on.

Apple's own guide: [Sign in to apps with your Apple Account using app-specific passwords](https://support.apple.com/en-us/102654).

**Not on iCloud?**

| Provider | Password for MailBridge |
|---|---|
| Your own domain at a web host | The normal password of the mailbox |
| Gmail | An app password from [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords). Needs 2-Step Verification. |
| Yahoo | An app password: Account Security > **Create app password** ([guide](https://help.yahoo.com/kb/sln15241.html)) |
| GMX, WEB.DE | Turn on POP3/IMAP access in the mail settings first, then create an app password (guides in German: [GMX](https://hilfe.gmx.net/sicherheit/2fa/anwendungsspezifisches-passwort.html), [WEB.DE](https://hilfe.web.de/account/logindaten/app-passwort.html)) |
| Fastmail | An app password ([guide](https://www.fastmail.com/help/articles/360058752854/)). Not available on the Basic plan. |
| Outlook.com, Microsoft 365 | Not supported. Microsoft only allows sign-in through a browser. |

## Set up a mail account

Pick an account from Mail, and MailBridge fills in the server settings (macOS asks once whether MailBridge may control Mail for this). Or choose Other… and enter them yourself. Then enter the password:

- **iCloud:** an app-specific password, see [Get your app-specific password](#get-your-app-specific-password-icloud).
- **Other mail providers:** usually the password of the mailbox, some need an app password too, see the table in the same section. If the server settings are missing or wrong, open Server settings and enter the ones from your provider.

MailBridge signs in once to check the data before it saves the account. Your AI app uses the account right away, without a restart. The first account is the sender of new drafts unless you ask for another one. You can change it under Options.

- The connection is always encrypted. Ports 993 and 465 use TLS, all other ports STARTTLS. There is no unencrypted mode.
- Mail does not share your signature with other apps, so enter it in the form as plain text if you want one.
- Accounts that only allow sign-in through a browser (OAuth), such as Microsoft 365, are not supported.

## Updates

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
- Updates are loaded over HTTPS and checked for SHA-256, bundle ID, version and signature integrity. The app is signed with a Developer ID, but the updater does not check whose it is, and the signing key is stored as a secret in GitHub Actions. Anyone with access to the GitHub account could therefore ship an update.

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

The GitHub Action (`.github/workflows/release.yml`) then builds app, disk image and extension, signs app and disk image, has Apple notarize them and publishes everything as a release. New users get `MailBridge.dmg`; the built-in updater needs `MailBridge.zip`, so keep both. It stops if tag and version do not match. On pull requests it runs the server tests. Add the label `mac-build` to also build, sign, notarize and test the Mac app, and do this once before you merge.

Signing needs these repository secrets. Without them pull requests build an app with an ad hoc signature, and a release stops.

| Secret | Content |
|---|---|
| `DEVELOPER_ID_P12` | "Developer ID Application" certificate with private key, exported as .p12, as Base64 |
| `DEVELOPER_ID_P12_PASSWORD` | Password of the .p12 file |
| `NOTARY_KEY` | App Store Connect API team key, content of the .p8 file |
| `NOTARY_KEY_ID` | Key ID of that key |
| `NOTARY_ISSUER_ID` | Issuer ID shown above the list of team keys |

## License

MIT
