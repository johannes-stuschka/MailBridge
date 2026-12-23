'use strict';

// Bestaetigung vor dem Senden: Dialog mit der vollstaendigen Mail, danach Touch ID bzw. das Mac-Passwort (confirm.jxa.js).

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { stripInvisible, countInvisible, lines } = require('./text');

const OSA = fs.existsSync('/usr/bin/osascript') ? '/usr/bin/osascript' : 'osascript';
const SCRIPT = path.join(__dirname, 'confirm.jxa.js');
const MAX = { recipients: 30, chars: 1500, lines: 35 };

// Fuer die Vorschau: unsichtbare Zeichen raus, Leerraum zusammenfassen, Leerzeilenbloecke kuerzen
const tidy = s => lines(stripInvisible(s)).map(l => l.replace(/[^\S\n]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

// Text des Dialogs. Was nicht vollstaendig hineinpasst, wird nicht gesendet.
function preview({ from, to, cc, bcc, subject, text, attachments }) {
  const all = to.concat(cc, bcc);
  if (all.length > MAX.recipients) throw new Error('More than ' + MAX.recipients + ' recipients - not sent through MailBridge for safety reasons.');
  const body = tidy(text), n = body.split('\n').length;
  if (body.length > MAX.chars || n > MAX.lines) {
    throw new Error('Text is too long for a complete preview (' + body.length + ' characters, ' + n + ' lines; max. ' + MAX.chars + '/' + MAX.lines + '). ' +
      'Not sent - the user should read the draft in their mail app and send it there.');
  }
  const hidden = countInvisible(text) + countInvisible(subject);
  const warnings = [
    hidden && hidden + ' invisible control characters in the text',
    bcc.length && 'Has Bcc recipients',
    all.length > 5 && all.length + ' recipients',
    attachments && attachments + (attachments === 1 ? ' attachment' : ' attachments')
  ].filter(Boolean).map(w => '⚠ ' + w + '\n').join('');
  return 'Your AI app wants to send this email through MailBridge:\n\n' + warnings + (warnings && '\n') +
    'From: ' + from + '\nTo: ' + to.join(', ') + '\n' + (cc.length ? 'Cc: ' + cc.join(', ') + '\n' : '') + (bcc.length ? 'Bcc: ' + bcc.join(', ') + '\n' : '') +
    'Subject: ' + tidy(subject) + '\n\n--- Text (complete, ' + body.length + ' characters) ---\n' + body;
}

// Die Mail geht ueber stdin: Programmargumente koennte jeder Benutzer des Macs in der Prozessliste lesen
function ask(request) {
  return new Promise((resolve, reject) => {
    const child = execFile(OSA, ['-l', 'JavaScript', SCRIPT], { timeout: 240000 }, (err, stdout, stderr) => {
      if (err) {
        if (err.code === 'ENOENT') return reject(new Error('osascript not found - sending only works on macOS.'));
        return reject(new Error('The confirmation dialog failed: ' + (err.killed ? 'timed out' : String(stderr).trim() || 'unknown error') + '. Nothing was sent.'));
      }
      try {
        const answer = JSON.parse(String(stdout).trim());
        // Nur ein ausdrueckliches true gilt als Zustimmung
        resolve({ confirmed: answer.confirmed === true, reason: answer.reason });
      } catch (e) {
        reject(new Error('The confirmation dialog gave no valid answer. Nothing was sent.'));
      }
    });
    child.stdin.on('error', () => {}); // Start gescheitert: den Fehler meldet execFile
    child.stdin.end(JSON.stringify(request));
  });
}

// Immer nur ein Dialog zugleich. info: { from, to, cc, bcc, subject, text, attachments }
let queue = Promise.resolve();
async function confirm(info) {
  const request = { message: preview(info), purpose: 'send an email to ' + info.to.concat(info.cc).join(', ') };
  const run = queue.then(() => ask(request));
  queue = run.catch(() => {});
  return run;
}

module.exports = { confirm, preview };
