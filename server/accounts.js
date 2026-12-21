'use strict';

// IMAP-Konten, die in der Menueleisten-App eingerichtet wurden. Die Datei enthaelt nur Serverdaten;
// das Passwort liegt im macOS-Schluesselbund und wird erst zum Anmelden gelesen.

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Imap } = require('./imap');

const SECURITY = fs.existsSync('/usr/bin/security') ? '/usr/bin/security' : 'security';
const KEYCHAIN_SERVICE = 'de.stuschka.mailbridge';
const FILE = path.join(os.homedir(), 'Library/Application Support/de.stuschka.mailbridge/accounts.json');

// Bei jedem Aufruf neu lesen: Aenderungen in der App gelten sofort, ohne Neustart des KI-Programms
function load() {
  let raw;
  try {
    raw = fs.readFileSync(FILE, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { language: 'en', accounts: [] };
    throw new Error('The MailBridge account settings could not be read: ' + e.code);
  }
  try {
    const cfg = JSON.parse(raw);
    return { language: cfg.language === 'de' ? 'de' : 'en', accounts: cfg.accounts.filter(a => a.email && a.imap && a.imap.host) };
  } catch (e) {
    throw new Error('The MailBridge account settings are damaged. Set up the IMAP accounts again in the MailBridge app.');
  }
}

const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

// Konto nach Name ("iCloud") oder Adresse
function find(name) {
  const { accounts } = load();
  return accounts.find(a => same(a.name, name)) || accounts.find(a => same(a.email, name)) || null;
}

function password(email) {
  return new Promise((resolve, reject) => {
    execFile(SECURITY, ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', email.toLowerCase(), '-w'], { timeout: 30000 }, (err, stdout) => {
      const value = String(stdout || '').trim();
      // Fehlertext nicht weitergeben, er koennte Teile der Ausgabe enthalten
      if (err || !value.startsWith('b64:')) {
        return reject(new Error('No password for ' + email + ' in the macOS keychain. Set up the account again in the MailBridge app.'));
      }
      resolve(Buffer.from(value.slice(4), 'base64').toString('utf8'));
    });
  });
}

// Eine Verbindung je Konto, Aufrufe laufen nacheinander. Nach 5 Minuten ohne Aufruf wird sie geschlossen.
const pool = new Map();
let closing = false;

// Das KI-Programm hat sich abgemeldet: laufende Aufrufe zu Ende bringen, dann alles schliessen, damit der Prozess endet
function closeAll() {
  closing = true;
  pool.forEach(slot => { if (slot.client) slot.client.close(); });
}

function withImap(account, fn) {
  const key = JSON.stringify([account.email, account.imap]);
  const slot = pool.get(key) || { queue: Promise.resolve(), client: null };
  pool.set(key, slot);
  const run = slot.queue.then(async () => {
    clearTimeout(slot.idle);
    let c = slot.client;
    slot.client = null;
    if (c && !c.dead) {
      // Nach Ruhezustand oder Netzwechsel ist die Verbindung tot, ohne dass es jemand merkt
      if (Date.now() - c.lastUsed > 20000) await c.command('NOOP', { timeout: 4000 }).catch(() => c.close());
    }
    if (!c || c.dead) {
      c = await Imap.open({ host: account.imap.host, port: account.imap.port, username: account.imap.username, password: await password(account.email) });
    }
    try {
      return await fn(c);
    } finally {
      if (closing) c.close();
      else if (!c.dead) {
        slot.client = c;
        slot.idle = setTimeout(() => c.close(), 5 * 60000);
        slot.idle.unref();
      }
    }
  });
  slot.queue = run.catch(() => {});
  return run;
}

module.exports = { load, find, same, password, withImap, closeAll };
