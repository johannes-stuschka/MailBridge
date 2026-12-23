'use strict';

// Mails lesen (MIME, Kopfzeilen, Zeichensaetze) und schreiben. Rohdaten liegen als latin1-Text vor:
// ein Zeichen = ein Byte, Stellen im Text sind also Stellen in der Mail.

const crypto = require('crypto');
const { oneLine } = require('./text');
const { htmlToText } = require('./html');

const latin1 = s => Buffer.from(s, 'latin1');

// Rohdaten nie mit trim() kuerzen: es haelt das Byte 0xA0 fuer Leerraum, das letzte von "à" in UTF-8
function trimAscii(s) {
  const blank = c => c === ' ' || c === '\t' || c === '\r' || c === '\n';
  let from = 0, to = s.length;
  while (from < to && blank(s[from])) from++;
  while (to > from && blank(s[to - 1])) to--;
  return s.slice(from, to);
}

function decodeCharset(buf, charset) {
  const name = String(charset || '').toLowerCase().replace(/^["']|["']$/g, '');
  if (!name || name === 'us-ascii' || name === 'ascii' || name === 'utf-8' || name === 'utf8') {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { /* falsch deklariert */ }
    return new TextDecoder(name.startsWith('utf') ? 'utf-8' : 'windows-1252').decode(buf);
  }
  try { return new TextDecoder(name).decode(buf); } catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}

function decodeQP(s) {
  const trim = l => {
    let n = l.length - (l.endsWith('\r') ? 1 : 0);
    const eol = l.slice(n);
    while (n && (l[n - 1] === ' ' || l[n - 1] === '\t')) n--;
    return l.slice(0, n) + eol;
  };
  return latin1(s.split('\n').map(trim).join('\n').replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (a, h) => String.fromCharCode(parseInt(h, 16))));
}

// RFC 2047: =?utf-8?Q?...?= ; benachbarte Woerter mit gleichem Zeichensatz erst zusammenfuegen (geteilte Umlaute)
function decodeWords(value) {
  const word = /=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi;
  const parts = [];
  let pos = 0, m;
  while ((m = word.exec(value))) {
    const between = value.slice(pos, m.index);
    const last = parts[parts.length - 1];
    const charset = m[1].split('*')[0].toLowerCase();
    const data = m[2].toLowerCase() === 'b' ? Buffer.from(m[3], 'base64') : decodeQP(m[3].replace(/_/g, '=20'));
    if (last && last.charset && /^\s*$/.test(between)) {
      if (last.charset === charset) last.data = Buffer.concat([last.data, data]);
      else parts.push({ charset, data });
    } else {
      parts.push({ text: between }, { charset, data });
    }
    pos = word.lastIndex;
  }
  parts.push({ text: value.slice(pos) });
  return parts.map(p => p.charset ? decodeCharset(p.data, p.charset) : decodeCharset(latin1(p.text), '')).join('');
}

// "text/html; charset=utf-8; name*0*=utf-8''..." -> { value, params } (RFC 2231)
function parseParams(raw) {
  const m = /^\s*([^;]*)/.exec(raw || '');
  const params = {}, parts = {};
  const re = /;\s*([^\s=;*]+)(?:\*(\d+))?(\*)?\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;]*))/g;
  let p;
  while ((p = re.exec(raw || ''))) {
    const value = p[4] !== undefined ? p[4].replace(/\\(.)/g, '$1') : trimAscii(p[5]);
    const name = p[1].toLowerCase();
    if (p[2] === undefined && !p[3]) params[name] = decodeWords(value);
    else (parts[name] = parts[name] || []).push({ n: Number(p[2] || 0), ext: !!p[3], value });
  }
  Object.keys(parts).forEach(name => {
    let charset = '';
    const bytes = parts[name].sort((a, b) => a.n - b.n).map((x, i) => {
      if (!x.ext) return x.value;
      const head = i === 0 ? /^([^']*)'[^']*'/.exec(x.value) : null;
      if (head) charset = head[1];
      return (head ? x.value.slice(head[0].length) : x.value).replace(/%([0-9A-Fa-f]{2})/g, (a, h) => String.fromCharCode(parseInt(h, 16)));
    }).join('');
    params[name] = decodeCharset(latin1(bytes), charset);
  });
  return { value: m[1].trim().toLowerCase(), params };
}

// Kopfzeilen als Liste { name, raw } (raw samt Umbruechen), dazu der Beginn des Inhalts
function parseHeaders(src, start, end) {
  const headers = [];
  let pos = start;
  while (pos < end) {
    let eol = src.indexOf('\n', pos);
    if (eol < 0 || eol >= end) eol = end;
    const line = src.slice(pos, eol).replace(/\r$/, '');
    pos = Math.min(eol + 1, end);
    if (line === '') break;
    if (/^[ \t]/.test(line) && headers.length) headers[headers.length - 1].raw += '\r\n' + line;
    else {
      const c = line.indexOf(':');
      if (c > 0) headers.push({ name: line.slice(0, c).trim(), raw: line.slice(c + 1).replace(/^ /, '') });
    }
  }
  return { headers, bodyStart: pos };
}

function header(node, name) {
  const h = node.headers.find(x => x.name.toLowerCase() === name.toLowerCase());
  return h ? trimAscii(h.raw.replace(/\r\n/g, '')) : '';
}

function parsePart(src, start, end, depth) {
  const { headers, bodyStart } = parseHeaders(src, start, end);
  const node = { src, start, end, headers, bodyStart, parts: [] };
  const type = parseParams(header(node, 'Content-Type') || 'text/plain');
  const disp = parseParams(header(node, 'Content-Disposition'));
  node.type = type.value || 'text/plain';
  node.charset = type.params.charset;
  node.encoding = header(node, 'Content-Transfer-Encoding').toLowerCase();
  node.cid = header(node, 'Content-ID').replace(/^<|>$/g, '');
  node.filename = oneLine(disp.params.filename || type.params.name || '');
  node.attachment = disp.value === 'attachment';
  if (node.type.startsWith('multipart/') && type.params.boundary && depth < 20) {
    const mark = '--' + type.params.boundary;
    let open = null, pos = bodyStart;
    while (pos < end) {
      const at = src.indexOf(mark, pos);
      if (at < 0 || at >= end) break;
      pos = at + mark.length;
      if (at !== bodyStart && src[at - 1] !== '\n') continue;
      const eol = src.indexOf('\n', pos);
      const rest = src.slice(pos, eol < 0 ? end : eol).trim();
      if (rest !== '' && rest !== '--') continue; // andere Grenze mit gleichem Anfang
      if (open !== null) node.parts.push(parsePart(src, open, Math.max(open, at - (src[at - 2] === '\r' ? 2 : 1)), depth + 1));
      open = rest === '--' || eol < 0 ? null : eol + 1;
      if (open === null) break;
      pos = open;
    }
    // Abgeschnittene Mail: der letzte Teil hat keine schliessende Grenze
    if (open !== null && open < end) node.parts.push(parsePart(src, open, end, depth + 1));
  }
  return node;
}

function parse(buf) {
  const src = buf.toString('latin1');
  return parsePart(src, 0, src.length, 0);
}

function content(node) {
  const body = node.src.slice(node.bodyStart, node.end);
  if (node.encoding === 'base64') return Buffer.from(body.replace(/[^A-Za-z0-9+/]/g, ''), 'base64');
  if (node.encoding === 'quoted-printable') return decodeQP(body);
  return latin1(body);
}
const textOf = node => decodeCharset(content(node), node.charset);

function walk(node) {
  return node.parts.length ? [].concat(...node.parts.map(walk)) : [node];
}

const isText = n => !n.attachment && !n.parts.length && (n.type === 'text/html' || n.type === 'text/plain') && !n.filename;

// Teile, die ein Mailprogramm als Text anzeigt: bei Alternativen die HTML-Fassung
function displayed(node) {
  if (!node.parts.length) return isText(node) ? [node] : [];
  if (node.type === 'multipart/alternative') {
    const options = node.parts.map(displayed).filter(o => o.length);
    return options.find(o => o.some(n => n.type === 'text/html')) || options[0] || [];
  }
  return [].concat(...node.parts.map(displayed));
}

const plainText = root => displayed(root).map(n => n.type === 'text/html' ? htmlToText(textOf(n)) : textOf(n)).join('\n');

function attachments(root) {
  return walk(root).filter(n => !isText(n) && (n.attachment || n.filename) && !(n.type.startsWith('multipart/')))
    .map(n => n.filename || n.type);
}

// Adressliste: Kommas in "Namen", <...> und (Kommentaren) trennen nicht
function parseAddresses(value) {
  const out = [];
  let cur = '', note = '', quoted = false, angle = false, comment = 0;
  const push = () => {
    const s = trimAscii(cur), old = trimAscii(note);
    cur = note = '';
    if (!s) return;
    const m = /^([\s\S]*?)<([^<>]*)>\s*$/.exec(s);
    const address = oneLine(m ? m[2] : s).replace(/\s+/g, '');
    if (!address) return;
    let name = m ? trimAscii(m[1]) : old; // alte Schreibweise: adresse (Name)
    if (/^".*"$/.test(name)) name = name.slice(1, -1).replace(/\\(.)/g, '$1');
    out.push({ name: oneLine(decodeWords(name)) || null, address });
  };
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (comment) {
      if (c === '(') comment++;
      else if (c === ')') comment--;
      if (comment) note += c === '\\' ? value[++i] || '' : c;
      continue;
    }
    if (c === '\\' && quoted) { cur += c + (value[++i] || ''); continue; }
    if (c === '"') quoted = !quoted;
    if (!quoted) {
      if (c === '(') { comment = 1; continue; }
      if (c === '<') angle = true;
      else if (c === '>') angle = false;
      else if (!angle && c === ':') { cur = ''; continue; } // Gruppenname
      else if (!angle && (c === ',' || c === ';')) { push(); continue; }
    }
    cur += c;
  }
  push();
  return out;
}

// ---------------------------------------------------------------------------
// Schreiben
// ---------------------------------------------------------------------------

const isAscii = s => /^[\x20-\x7E]*$/.test(s);

function encodeWords(s) {
  if (isAscii(s) && !s.includes('=?')) return s;
  const words = [];
  let chunk = '';
  for (const ch of s) {
    if (Buffer.byteLength(chunk + ch) > 42) { words.push(chunk); chunk = ''; }
    chunk += ch;
  }
  words.push(chunk);
  return words.map(w => '=?utf-8?B?' + Buffer.from(w).toString('base64') + '?=').join(' ');
}

function formatAddress(a) {
  const name = oneLine(a.name || '');
  if (!name || name === a.address) return a.address;
  const shown = isAscii(name) && !name.includes('=?') ? '"' + name.replace(/(["\\])/g, '\\$1') + '"' : encodeWords(name);
  return shown + ' <' + a.address + '>';
}

// Lange Kopfzeilen an Leerzeichen umbrechen
function fold(name, value) {
  let line = name + ':', out = '';
  for (const word of String(value).split(' ')) {
    if (line.length + 1 + word.length > 76 && line !== name + ':') { out += line + '\r\n'; line = ''; }
    line += ' ' + word;
  }
  return out + line + '\r\n';
}

function encodeQP(text) {
  const bytes = Buffer.from(String(text).replace(/\r\n?|\n/g, '\r\n'));
  let out = '', line = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 13 && bytes[i + 1] === 10) { out += line + '\r\n'; line = ''; i++; continue; }
    const eol = i + 1 === bytes.length || (bytes[i + 1] === 13 && bytes[i + 2] === 10);
    // "From " und "." am Zeilenanfang mitkodieren: manche Server veraendern sie
    const plain = (b >= 33 && b <= 126 && b !== 61 && !(line === '' && (b === 46 || b === 70))) || ((b === 32 || b === 9) && !eol);
    const s = plain ? String.fromCharCode(b) : '=' + b.toString(16).toUpperCase().padStart(2, '0');
    if (line.length + s.length > 75) { out += line + '=\r\n'; line = ''; }
    line += s;
  }
  return out + line;
}

const base64Lines = buf => buf.toString('base64').replace(/.{76}(?=.)/g, '$&\r\n');

function dateHeader(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset(), a = Math.abs(off);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ', ' + d.getDate() + ' ' +
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getFullYear() + ' ' +
    p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + ' ' + (off < 0 ? '-' : '+') + p(Math.floor(a / 60)) + p(a % 60);
}

const messageId = email => '<' + crypto.randomUUID().toUpperCase() + '@' + email.split('@')[1] + '>';

const textPart = (type, text) =>
  'Content-Type: ' + type + '; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n' + encodeQP(text) + '\r\n';

function multipart(type, parts) {
  const b = 'MailBridge=_' + crypto.randomBytes(16).toString('hex');
  return 'Content-Type: multipart/' + type + '; boundary="' + b + '"\r\n\r\n' +
    parts.map(p => '--' + b + '\r\n' + p).join('') + '--' + b + '--\r\n';
}

// headers: [[Name, fertiger Wert]], images: Teile der Ursprungsmail, auf die das HTML per cid: verweist
function build(headers, html, images) {
  let body = textPart('text/html', html);
  if (images && images.length) {
    body = multipart('related; type="text/html"', [body].concat(images.map(n => {
      const name = n.filename ? encodeWords(n.filename).replace(/["\\\r\n]/g, '') : '';
      return 'Content-Type: ' + n.type + (name ? '; name="' + name + '"' : '') + '\r\nContent-Transfer-Encoding: base64\r\n' +
        'Content-Disposition: inline' + (name ? '; filename="' + name + '"' : '') + '\r\nContent-ID: <' + n.cid + '>\r\n\r\n' +
        base64Lines(content(n)) + '\r\n';
    })));
  }
  return latin1(headers.filter(h => h[1]).map(h => fold(h[0], h[1])).join('') + 'MIME-Version: 1.0\r\n' +
    multipart('alternative', [textPart('text/plain', htmlToText(html)), body]));
}

// Mail mit geaenderten Kopfzeilen (null = entfernen) und ausgetauschten Textteilen; alles andere bleibt Byte fuer Byte gleich.
// texts: Map Knoten -> neuer Text
function rewrite(root, changes, texts) {
  const names = Object.keys(changes);
  const swapped = texts && texts.has(root);
  const drop = names.map(n => n.toLowerCase()).concat(swapped ? ['content-type', 'content-transfer-encoding'] : []);
  let head = names.filter(n => changes[n]).map(n => fold(n, changes[n])).join('');
  root.headers.filter(h => !drop.includes(h.name.toLowerCase())).forEach(h => { head += h.name + ': ' + h.raw + '\r\n'; });
  if (swapped) return latin1(head + textPart(root.type, texts.get(root)));
  let body = '', pos = root.bodyStart;
  walk(root).filter(n => texts && texts.has(n)).forEach(n => {
    const extra = n.headers.filter(h => !/^content-(type|transfer-encoding)$/i.test(h.name)).map(h => h.name + ': ' + h.raw + '\r\n').join('');
    body += root.src.slice(pos, n.start) + extra + textPart(n.type, texts.get(n)).replace(/\r\n$/, '');
    pos = n.end;
  });
  return latin1(head + '\r\n' + body + root.src.slice(pos));
}

module.exports = {
  parse, header, content, textOf, walk, displayed, isText, plainText, attachments, parseAddresses, decodeWords,
  encodeWords, formatAddress, dateHeader, messageId, build, rewrite, encodeQP
};
