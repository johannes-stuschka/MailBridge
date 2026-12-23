'use strict';

// Kleiner IMAP-Client (RFC 3501 plus UIDPLUS, SPECIAL-USE, LIST-STATUS). Immer verschluesselt, ein Befehl nach dem anderen.

const net = require('net');
const tls = require('tls');

// Meldungen des Servers sind fremder Text: kurz halten, keine Steuerzeichen
const clean = s => String(s).replace(/[^\x20-\x7E]+/g, ' ').trim().slice(0, 200);

function netError(e, host) {
  const hints = {
    ENOTFOUND: 'Server ' + host + ' not found. Check the server name and your internet connection.',
    EAI_AGAIN: 'Server ' + host + ' could not be looked up. Is the Mac offline?',
    ECONNREFUSED: host + ' refused the connection. Check the port.',
    ERR_TLS_CERT_ALTNAME_INVALID: 'The certificate of ' + host + ' belongs to another server name. Use the server name given by your mail provider.'
  };
  return new Error(hints[e.code] || 'Connection to ' + host + ' failed: ' + clean(e.message));
}

// 993 und 465 sprechen sofort TLS, alle anderen Ports wechseln per STARTTLS dorthin
const directTls = port => port === 993 || port === 465;

// Zertifikate immer pruefen, auch wenn NODE_TLS_REJECT_UNAUTHORIZED es abschaltet. Neben den Stellen, die Node kennt, gelten
// die im macOS-Schluesselbund (z. B. einer Firma), wie in Mail und beim Anmeldetest der App; aeltere Node-Versionen koennen das nicht.
let trusted;
function tlsOptions(host) {
  if (!trusted) {
    const ca = tls.getCACertificates ? tls.getCACertificates('default').concat(tls.getCACertificates('system')) : undefined;
    trusted = tls.createSecureContext({ ca });
  }
  return { servername: host, rejectUnauthorized: true, secureContext: trusted };
}

const TIMEOUT = 15000;

function connect({ host, port }, timeout = TIMEOUT) {
  return new Promise((resolve, reject) => {
    const socket = directTls(port) ? tls.connect(Object.assign({ host, port }, tlsOptions(host))) : net.connect({ host, port });
    const fail = e => { clearTimeout(timer); socket.destroy(); reject(netError(e, host)); };
    const timer = setTimeout(() => fail(new Error('timed out')), timeout);
    socket.once('error', fail);
    socket.once(directTls(port) ? 'secureConnect' : 'connect', () => {
      clearTimeout(timer);
      socket.removeListener('error', fail);
      resolve(socket);
    });
  });
}

function upgrade(socket, host, timeout = TIMEOUT) {
  return new Promise((resolve, reject) => {
    const secure = tls.connect(Object.assign({ socket }, tlsOptions(host)));
    const fail = e => { clearTimeout(timer); secure.destroy(); socket.destroy(); reject(netError(e, host)); };
    const timer = setTimeout(() => fail(new Error('timed out')), timeout);
    // Bleibt haengen: nach dem Abbruch kann noch ein Fehler kommen, der sonst den Prozess beendet
    secure.on('error', fail);
    secure.once('close', () => fail(new Error('closed during the TLS handshake')));
    secure.once('secureConnect', () => { clearTimeout(timer); secure.removeAllListeners('error'); secure.removeAllListeners('close'); resolve(secure); });
  });
}

// Zeit fuers Hochladen: mindestens 2 Minuten, dazu genug fuer eine langsame Leitung (50 KB/s)
const uploadTime = bytes => 120000 + bytes / 50;

// Modified UTF-7 fuer Postfachnamen ("Entw&APw-rfe")
function decodeMailbox(s) {
  return s.replace(/&([^-]*)-/g, (all, b) => {
    if (!b) return '&';
    const buf = Buffer.from(b.replace(/,/g, '/'), 'base64');
    let out = '';
    for (let i = 0; i + 1 < buf.length; i += 2) out += String.fromCharCode(buf.readUInt16BE(i));
    return out;
  });
}

function encodeMailbox(s) {
  return s.replace(/&/g, '&-').replace(/[^\x20-\x7E]+/g, run => {
    const buf = Buffer.alloc(run.length * 2);
    for (let i = 0; i < run.length; i++) buf.writeUInt16BE(run.charCodeAt(i), i * 2);
    return '&' + buf.toString('base64').replace(/\//g, ',').replace(/=+$/, '') + '-';
  });
}

// Wert als Argument: "..." oder Literal, nie roh (sonst liessen sich Befehle einschmuggeln)
function astring(s) {
  return /^[\x20-\x7E]*$/.test(s) ? '"' + s.replace(/(["\\])/g, '\\$1') + '"' : Buffer.from(s);
}

// Antwort (abwechselnd Text und Literale) in verschachtelte Listen zerlegen
function parseResponse(pieces) {
  const root = [];
  const stack = [root];
  const add = v => stack[stack.length - 1].push(v);
  for (const piece of pieces) {
    if (Buffer.isBuffer(piece)) { add(piece); continue; }
    let i = 0;
    while (i < piece.length) {
      const c = piece[i];
      if (c === ' ') { i++; } else if (c === '(') { const l = []; add(l); stack.push(l); i++; } else if (c === ')') { if (stack.length > 1) stack.pop(); i++; } else if (c === '"') {
        let s = '';
        for (i++; i < piece.length && piece[i] !== '"'; i++) s += piece[i] === '\\' ? piece[++i] : piece[i];
        add(s);
        i++;
      } else {
        let depth = 0;
        const start = i;
        for (; i < piece.length; i++) {
          if (piece[i] === '[') depth++;
          else if (piece[i] === ']') depth--;
          else if (depth <= 0 && /[ ()]/.test(piece[i])) break;
        }
        const atom = piece.slice(start, i);
        if (!/^\{\d+\}$/.test(atom)) add(atom === 'NIL' ? null : atom);
      }
    }
  }
  return root;
}

class Imap {
  constructor(host) {
    this.host = host;
    this.chunks = [];
    this.size = 0;
    this.need = 0;
    this.tag = 0;
    this.caps = new Set();
    this.lastUsed = Date.now();
  }

  static async open({ host, port, username, password }) {
    const c = new Imap(host);
    const greeting = c.expectGreeting();
    try {
      c.attach(await connect({ host, port }));
      await greeting;
      if (!directTls(port)) {
        await c.command('STARTTLS');
        // Alles, was vor der Verschluesselung ankam, verwerfen
        c.socket.removeAllListeners();
        c.chunks = [];
        c.size = c.need = 0;
        c.attach(await upgrade(c.socket, host));
      }
      await c.capability();
      try {
        if (c.caps.has('AUTH=PLAIN')) {
          await c.command('AUTHENTICATE PLAIN', { answer: Buffer.from('\0' + username + '\0' + password).toString('base64') });
        } else {
          await c.command(['LOGIN ', astring(username), ' ', astring(password)]);
        }
      } catch (e) {
        if (e.status) throw new Error('Login to ' + host + ' was rejected. Check user name and password in MailBridge (iCloud needs an app-specific password).');
        throw e;
      }
      // Erst nach der Anmeldung nennen manche Server (z. B. iCloud) alle Faehigkeiten
      await c.capability();
      return c;
    } catch (e) {
      greeting.catch(() => {});
      c.close();
      throw e;
    }
  }

  expectGreeting() {
    return new Promise((resolve, reject) => { this.pending = { greeting: true, resolve, reject, untagged: [] }; this.arm(); });
  }

  attach(socket) {
    this.socket = socket;
    socket.setNoDelay(true);
    socket.on('data', d => { this.chunks.push(d); this.size += d.length; if (this.size >= this.need) this.drain(); else this.arm(); });
    socket.on('error', e => this.fail(netError(e, this.host)));
    socket.on('close', () => this.fail(new Error('Connection to ' + this.host + ' was closed.')));
  }

  arm() {
    clearTimeout(this.timer);
    if (this.pending) this.timer = setTimeout(() => this.fail(new Error(this.host + ' did not answer in time.')), this.pending.timeout || 60000);
  }

  fail(err) {
    clearTimeout(this.timer);
    this.dead = true;
    if (this.socket) this.socket.destroy();
    const p = this.pending;
    this.pending = null;
    if (p) p.reject(err);
  }

  close() { this.fail(new Error('Connection closed.')); }

  drain() {
    let buf = Buffer.concat(this.chunks);
    this.need = 0;
    for (;;) {
      const pieces = [];
      let pos = 0, complete = false;
      for (;;) {
        const eol = buf.indexOf('\r\n', pos);
        if (eol < 0) break;
        const line = buf.toString('latin1', pos, eol);
        pieces.push(line);
        pos = eol + 2;
        const lit = /\{(\d+)\}$/.exec(line);
        if (!lit) { complete = true; break; }
        const end = pos + Number(lit[1]);
        if (buf.length < end) { this.need = end + 2; break; }
        pieces.push(Buffer.from(buf.subarray(pos, end)));
        pos = end;
      }
      if (!complete) break;
      buf = buf.subarray(pos);
      this.receive(pieces);
    }
    this.chunks = [buf];
    this.size = buf.length;
    this.arm();
  }

  receive(pieces) {
    const p = this.pending;
    const line = pieces[0];
    if (!p) return;
    if (p.greeting) {
      this.pending = null;
      if (/^\* (OK|PREAUTH)/i.test(line)) p.resolve();
      else p.reject(new Error(this.host + ' refused the connection: ' + clean(line.slice(2))));
    } else if (line.startsWith('* ')) {
      p.untagged.push({ line: line.slice(2), data: parseResponse([line.slice(2)].concat(pieces.slice(1))) });
    } else if (line.startsWith('+')) {
      const next = p.answers.shift();
      this.socket.write(next === undefined ? '*\r\n' : next);
    } else if (line.startsWith(p.tag + ' ')) {
      this.pending = null;
      const m = /^(OK|NO|BAD)\b ?(.*)$/i.exec(line.slice(p.tag.length + 1)) || [null, 'BAD', line];
      if (m[1].toUpperCase() === 'OK') return p.resolve({ text: m[2], untagged: p.untagged });
      const err = new Error('Mail server: ' + clean(m[2]));
      err.status = m[1].toUpperCase();
      p.reject(err);
    }
  }

  // parts: Text oder Liste aus Text und Buffern (Literale). Buffer schickt der Client erst, wenn der Server "+" sagt.
  command(parts, { answer, timeout } = {}) {
    if (this.dead || this.pending) return Promise.reject(new Error('Connection to ' + this.host + ' is not available.'));
    const tag = 'M' + (++this.tag);
    const sends = [tag + ' '];
    [].concat(parts).forEach(p => {
      if (Buffer.isBuffer(p)) { sends[sends.length - 1] += '{' + p.length + '}\r\n'; sends.push(p, ''); } else {
        if (/[\r\n\0]/.test(p)) throw new Error('Invalid characters in mail command.');
        sends[sends.length - 1] += p;
      }
    });
    sends[sends.length - 1] += '\r\n';
    const writes = [Buffer.from(sends[0], 'latin1')];
    for (let i = 1; i < sends.length; i += 2) writes.push(Buffer.concat([sends[i], Buffer.from(sends[i + 1], 'latin1')]));
    if (answer !== undefined) writes.push(answer + '\r\n');
    this.lastUsed = Date.now();
    return new Promise((resolve, reject) => {
      this.pending = { tag, resolve, reject, untagged: [], answers: writes.slice(1), timeout };
      this.arm();
      this.socket.write(writes[0]);
    }).finally(() => { clearTimeout(this.timer); this.lastUsed = Date.now(); });
  }

  async capability() {
    const r = await this.command('CAPABILITY');
    this.caps = new Set([].concat(...r.untagged.filter(u => /^CAPABILITY /i.test(u.line)).map(u => u.line.toUpperCase().split(' ').slice(1))));
  }

  // [{ name, path (Rohname), flags, unseen }]
  async list(withUnseen) {
    const status = withUnseen && this.caps.has('LIST-STATUS') && this.caps.has('LIST-EXTENDED');
    const special = this.caps.has('SPECIAL-USE') && this.caps.has('LIST-EXTENDED');
    const ret = [special && 'SPECIAL-USE', status && 'STATUS (UNSEEN)'].filter(Boolean);
    const r = await this.command('LIST "" "*"' + (ret.length ? ' RETURN (' + ret.join(' ') + ')' : ''));
    const text = v => Buffer.isBuffer(v) ? v.toString('latin1') : String(v);
    const boxes = r.untagged.filter(u => /^LIST$/i.test(u.data[0])).map(u => ({
      path: text(u.data[3]), name: decodeMailbox(text(u.data[3])), delimiter: u.data[2] && text(u.data[2]),
      flags: (u.data[1] || []).map(f => String(f).toLowerCase()), unseen: null
    })).filter(b => !b.flags.includes('\\noselect') && !b.flags.includes('\\nonexistent'));
    if (!withUnseen) return boxes;
    const unseen = u => Number(u.data[2][u.data[2].findIndex(x => /^UNSEEN$/i.test(x)) + 1]);
    if (!status) {
      for (const b of boxes) r.untagged.push(...(await this.command(['STATUS ', astring(b.path), ' (UNSEEN)']).catch(e => { if (!e.status) throw e; return { untagged: [] }; })).untagged);
    }
    r.untagged.filter(u => /^STATUS$/i.test(u.data[0])).forEach(u => {
      const box = boxes.find(b => b.path === text(u.data[1]));
      if (box) box.unseen = unseen(u);
    });
    return boxes;
  }

  async select(path, write) {
    const r = await this.command([(write ? 'SELECT ' : 'EXAMINE '), astring(path)]);
    const num = re => { const m = r.untagged.map(u => re.exec(u.line)).find(Boolean); return m ? Number(m[1]) : 0; };
    return { exists: num(/^(\d+) EXISTS/i), uidvalidity: num(/\[UIDVALIDITY (\d+)\]/i) };
  }

  async search(criteria) {
    const r = await this.command(['UID SEARCH '].concat(criteria));
    return [].concat(...r.untagged.filter(u => /^SEARCH$/i.test(u.data[0])).map(u => u.data.slice(1).map(Number))).filter(Boolean).sort((a, b) => a - b);
  }

  // Liefert [{ uid, flags, date, size, body }]
  async fetch(set, items, byUid = true) {
    const r = await this.command((byUid ? 'UID ' : '') + 'FETCH ' + set + ' (UID ' + items + ')', { timeout: 120000 });
    // Eine Mail kann auf mehrere Antworten verteilt sein, und Server melden zwischendurch geaenderte Markierungen anderer Mails
    const mails = new Map();
    r.untagged.filter(u => /^FETCH$/i.test(u.data[1]) && Array.isArray(u.data[2])).forEach(u => {
      const out = {};
      for (let i = 0; i + 1 < u.data[2].length; i += 2) {
        const key = String(u.data[2][i]).toUpperCase(), v = u.data[2][i + 1];
        if (key === 'UID') out.uid = Number(v);
        else if (key === 'FLAGS') out.flags = v.map(f => String(f).toLowerCase());
        else if (key === 'INTERNALDATE') out.date = new Date(String(v).trim().replace(/-/, ' ').replace(/-/, ' '));
        else if (key === 'RFC822.SIZE') out.size = Number(v);
        else if (key.startsWith('BODY[')) out.body = Buffer.isBuffer(v) ? v : Buffer.from(v || '', 'latin1');
      }
      if (out.uid) mails.set(out.uid, Object.assign(mails.get(out.uid) || {}, out));
    });
    return [...mails.values()];
  }

  // Legt eine Mail ab; UID der neuen Mail, falls der Server sie nennt
  async append(path, flags, raw) {
    const r = await this.command(['APPEND ', astring(path), ' (' + flags + ') ', raw], { timeout: uploadTime(raw.length) });
    const m = /\[APPENDUID (\d+) (\d+)\]/i.exec(r.text);
    return m ? { uidvalidity: Number(m[1]), uid: Number(m[2]) } : null;
  }

  // Loescht genau diese Mail im gewaehlten Postfach, nie andere, die dort schon als geloescht markiert sind
  async remove(uid) {
    await this.command('UID STORE ' + uid + ' +FLAGS.SILENT (\\Deleted)');
    if (this.caps.has('UIDPLUS')) return this.command('UID EXPUNGE ' + uid);
    const marked = await this.search('DELETED');
    if (marked.length === 1 && marked[0] === uid) await this.command('EXPUNGE');
  }
}

module.exports = { Imap, astring, connect, upgrade, uploadTime, directTls, clean, encodeMailbox, decodeMailbox, parseResponse };
