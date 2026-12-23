'use strict';

// Das Noetigste an HTML fuer Mails: in Text umwandeln, zitieren und den eigenen Text eines Entwurfs
// austauschen, ohne Signatur und Verlauf anzufassen (alles dahinter bleibt Zeichen fuer Zeichen gleich).

const { lines, squash, startsQuote, trimRight } = require('./text');

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['style', 'script', 'title', 'textarea', 'xml']);
const BLOCK = new Set(['address', 'article', 'blockquote', 'body', 'center', 'dd', 'div', 'dl', 'dt', 'fieldset', 'footer', 'form',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tr', 'ul']);

const LATIN1 = ('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para ' +
  'middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml ' +
  'Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave ' +
  'aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ' +
  'ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml').split(' ');
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', euro: '€', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚',
  ldquo: '“', rdquo: '”', bdquo: '„', lsaquo: '‹', rsaquo: '›', hellip: '…', bull: '•', trade: '™', larr: '←', rarr: '→',
  zwnj: '\u200C', zwj: '\u200D', lrm: '\u200E', rlm: '\u200F', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009'
};
LATIN1.forEach((n, i) => { ENTITIES[n] = String.fromCharCode(160 + i); });

function decodeEntities(s) {
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,30}));?/gi, (all, hex, dec, name) => {
    if (name) return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : all;
    const code = hex ? parseInt(hex, 16) : parseInt(dec, 10);
    return code > 0 && code <= 0x10FFFF && !(code >= 0xD800 && code <= 0xDFFF) ? String.fromCodePoint(code) : '\uFFFD';
  });
}

const escapeHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// type: text | open | close | void | raw (style/script samt Inhalt) | other (Kommentar, Doctype)
// Laeuft einmal durch, ohne zurueckzuspringen: praeparierte Mails duerfen den Server nicht aufhalten.
function tokenize(html) {
  const tokens = [];
  const nameAt = /<(\/?)([a-z][^\s\/>]*)/iy, special = /["'>]/g;
  let from = 0, pos = 0;
  const until = (needle, at) => { const i = html.indexOf(needle, at); return i < 0 ? html.length : i + needle.length; };
  // Ende des Tags; Anfuehrungszeichen zaehlen nur direkt hinter "="
  const tagEnd = at => {
    special.lastIndex = at;
    for (let m; (m = special.exec(html));) {
      if (m[0] === '>') return special.lastIndex;
      let i = m.index - 1;
      while (i > at && /\s/.test(html[i])) i--;
      if (html[i] !== '=') continue;
      special.lastIndex = until(m[0], special.lastIndex);
    }
    return html.length;
  };
  while ((pos = html.indexOf('<', pos)) >= 0) {
    const t = { type: 'other', start: pos };
    nameAt.lastIndex = pos;
    const m = nameAt.exec(html);
    if (m) {
      t.name = m[2].toLowerCase();
      t.end = tagEnd(nameAt.lastIndex);
      t.attrs = html.slice(nameAt.lastIndex, t.end - 1);
      t.type = m[1] ? 'close' : VOID.has(t.name) ? 'void' : 'open';
      if (t.type === 'open' && RAW.has(t.name)) {
        const close = new RegExp('</' + t.name + '\\s*>', 'gi');
        close.lastIndex = t.end;
        t.end = close.exec(html) ? close.lastIndex : html.length;
        t.type = 'raw';
      }
    } else if (html.startsWith('<!--', pos)) t.end = until('-->', pos + 4);
    else if (html[pos + 1] === '!' || html[pos + 1] === '?') t.end = until('>', pos);
    else { pos++; continue; }
    if (t.start > from) tokens.push({ type: 'text', start: from, end: t.start });
    tokens.push(t);
    from = pos = t.end;
  }
  if (html.length > from) tokens.push({ type: 'text', start: from, end: html.length });
  return tokens;
}

function attr(token, name) {
  const m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(token.attrs || '');
  return m ? decodeEntities(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]) : '';
}

// Tags, deren Ende HTML nicht verlangt: welche ein neues Tag schliesst und bis wohin nach ihnen gesucht wird.
// Schrift-Tags dazwischen wirken wie im Browser weiter, ausser ueber Tabellenzellen hinweg (all).
const CELL = { close: ['td', 'th'], stop: ['table'], all: true };
const ENDS = {
  li: { close: ['li'], stop: ['ul', 'ol', 'table', 'td', 'th', 'blockquote'] },
  dt: { close: ['dt', 'dd'], stop: ['dl', 'table', 'td', 'th', 'blockquote'] },
  td: CELL,
  th: CELL,
  tr: { close: ['tr'], stop: ['table'], all: true }
};
ENDS.dd = ENDS.dt;
ENDS.tbody = ENDS.thead = ENDS.tfoot = ENDS.tr;
const P = { close: ['p'], stop: ['table', 'td', 'th', 'caption', 'button', 'object'] };

// Zitattiefe, Sichtbarkeit und <pre> ergeben sich aus dem Tag selbst und dem darueber
function inherit(t, parent) {
  t.quotes = parent.quotes + (t.name === 'blockquote' ? 1 : 0);
  t.hidden = parent.hidden || t.hides;
  t.pre = parent.pre || t.name === 'pre';
}
const ROOT = { quotes: 0, hidden: false, pre: false };

function impliedEnd(stack, { close, stop, all }) {
  if (!close.some(n => stack.count.get(n))) return;
  let i = stack.length - 1;
  while (i >= 0 && !close.includes(stack[i].name)) if (stop.includes(stack[i--].name)) return;
  if (i < 0) return;
  stack.splice(i).forEach((t, n) => {
    if (n === 0 || all || BLOCK.has(t.name)) return stack.count.set(t.name, stack.count.get(t.name) - 1);
    inherit(t, stack[stack.length - 1] || ROOT);
    stack.push(t);
  });
}

// Stapel offener Tags; false bei einem schliessenden Tag ohne offenes und bei unsinnig tiefer Verschachtelung
function track(stack, t) {
  const count = stack.count = stack.count || new Map(); // offene Tags je Name: spart die Suche bei Tags, die nie geoeffnet wurden
  if (t.type === 'open') {
    if (BLOCK.has(t.name)) impliedEnd(stack, P);
    if (ENDS[t.name]) impliedEnd(stack, ENDS[t.name]);
    if (stack.length >= 500) return false;
    count.set(t.name, (count.get(t.name) || 0) + 1);
    // Versteckter Text ist fuer den Nutzer unsichtbar und soll auch das Modell nicht erreichen
    t.hides = /none/i.test(t.attrs) && /display\s*:\s*none/i.test(attr(t, 'style'));
    inherit(t, stack[stack.length - 1] || ROOT);
    stack.push(t);
    return true;
  }
  if (!count.get(t.name)) return false;
  for (let last; (last = stack.pop());) {
    count.set(last.name, count.get(last.name) - 1);
    if (last.name === t.name) break;
  }
  return true;
}

// Zeilen des sichtbaren Texts: { text, start (Stelle im HTML), quote (Zitattiefe) }
function textLines(html, from = 0, to = html.length, tokens = tokenize(html)) {
  const out = [];
  const stack = [];
  let cur = null, fresh = true;
  const flush = force => {
    if (cur || force) out.push({ text: cur ? trimRight(cur.text) : '', start: cur ? cur.start : null, quote: cur ? cur.quote : depth() });
    cur = null;
    fresh = true;
  };
  const top = () => stack[stack.length - 1] || {};
  const depth = () => top().quotes || 0;
  for (const t of tokens) {
    if (t.start < from || t.start >= to) continue;
    if (t.type === 'open' || t.type === 'close') {
      if (BLOCK.has(t.name)) flush(false);
      if (t.type === 'open' && t.name === 'p' || t.type === 'close' && /^(p|h[1-6]|ul|ol|table)$/.test(t.name)) {
        if (out.length && out[out.length - 1].text) flush(true);
      }
      track(stack, t);
      if (/^t[dh]$/.test(t.name) && cur && !/\s$/.test(cur.text)) cur.text += ' ';
      if (t.type === 'open' && t.name === 'li') { cur = { text: '• ', start: t.start, quote: depth() }; fresh = true; }
      continue;
    }
    if (top().hidden) continue;
    if (t.type === 'void' && t.name === 'br') flush(true);
    if (t.type !== 'text') continue;
    const pre = top().pre;
    // Ein <pre> kann mitten im Text geteilt sein (eigener Text | Signatur)
    let at = t.start;
    html.slice(t.start, Math.min(t.end, to)).split(pre ? '\n' : /$^/).forEach((part, i) => {
      if (i) flush(true);
      const start = at;
      at += part.length + 1;
      const c = decodeEntities(pre ? part.replace(/\r$/, '') : part);
      let s = pre ? c : c.replace(/[ \t\r\n\f]+/g, ' ');
      if (!pre && fresh) s = s.replace(/^ /, '');
      if (!s) return;
      if (!cur) cur = { text: '', start, quote: depth() };
      if (!pre && cur.text.endsWith(' ')) s = s.replace(/^ /, '');
      cur.text += s;
      fresh = false;
    });
  }
  flush(false);
  return out;
}

// Mehr Zitatzeichen je Zeile gibt es nicht: aus 16 Zeichen HTML wuerden sonst bis zu 500 Zeichen Text
const MAX_QUOTES = 20;

function htmlToText(html, from, to, tokens) {
  const out = [];
  let below = 0; // Zitattiefe der naechsten Zeile: leere Zeilen am Ende eines Zitats fallen weg
  for (const l of textLines(html, from, to, tokens).reverse()) {
    if (!l.text.trim() && l.quote > below) continue;
    below = l.quote;
    out.push(trimRight((l.quote ? '>'.repeat(Math.min(l.quote, MAX_QUOTES)) + ' ' : '') + l.text.replace(/\u00A0/g, ' ')));
  }
  return out.reverse().join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function textToHtml(text) {
  return lines(text).map(l =>
    '<div>' + (escapeHtml(l).replace(/^ +| {2,}/g, s => '&nbsp;'.repeat(s.length)) || '<br>') + '</div>').join('');
}

function bodyRange(html, tokens) {
  const body = tokens.find(t => t.type === 'open' && t.name === 'body');
  const head = tokens.find(t => t.type === 'close' && t.name === 'head');
  const start = body ? body.end : head ? head.end : 0;
  const end = tokens.filter(t => t.type === 'close' && (t.name === 'body' || t.name === 'html') && t.start >= start)[0];
  return { body, start, end: end ? end.start : html.length };
}

// Inhalt einer fremden Mail so verpacken, dass er im Zitat bleibt: ohne aktive Inhalte, ohne ueberzaehlige Schluss-Tags
function quotable(html) {
  const tokens = tokenize(html);
  const range = bodyRange(html, tokens);
  const stack = [];
  let out = '';
  for (const t of tokens) {
    const src = html.slice(t.start, t.end);
    if (t.type === 'raw') { if (t.name === 'style') out += src; continue; }
    if (t.start < range.start || t.start >= range.end) continue;
    if (t.type === 'other' || /^(base|meta|link|embed|iframe|object|html|head|body)$/.test(t.name || '')) continue;
    if ((t.type === 'open' || t.type === 'close') && !track(stack, t)) continue;
    out += src;
  }
  out += stack.reverse().map(t => '</' + t.name + '>').join('');
  const style = range.body ? attr(range.body, 'style') : '';
  return '<div' + (style ? ' style="' + escapeHtml(style) + '"' : '') + '>' + out + '</div>';
}

const SIGNATURE_MARK = '<br id="lineBreakAtBeginningOfSignature">';

function isQuoteTag(t) {
  if (t.type !== 'open') return false;
  return (t.name === 'blockquote' && /cite/i.test(attr(t, 'type'))) ||
    /\b(gmail_quote|moz-cite-prefix)\b/.test(attr(t, 'class')) || /^(divRplyFwdMsg|appendonsend)$/.test(attr(t, 'id'));
}

function isSignatureTag(t) {
  return /^(lineBreakAtBeginningOfSignature|AppleMailSignature|Signature)$/i.test(attr(t, 'id')) ||
    /\b(gmail_signature|moz-signature)\b/.test(attr(t, 'class'));
}

// Zerlegt einen Entwurf in eigenen Text | Signatur | Verlauf (Stellen im HTML, null = nicht gefunden)
function splitDraft(html, signature, tokens = tokenize(html)) {
  const { start, end } = bodyRange(html, tokens);
  const inside = tokens.filter(t => t.start >= start && t.start < end);
  const min = list => list.filter(n => n !== null && n !== undefined).reduce((a, b) => (a === null || b < a ? b : a), null);

  const textQuote = textLines(html, start, end, tokens).find(l => startsQuote(l.text));
  const quote = min([(inside.find(isQuoteTag) || {}).start, textQuote && textQuote.start]);
  const ownEnd = quote === null ? end : quote;

  let sig = min([(inside.find(t => t.start < ownEnd && isSignatureTag(t)) || {}).start]);
  if (sig === null) {
    const own = textLines(html, start, ownEnd, tokens);
    const wanted = signature ? squash(signature) : '';
    const last = own.length - 2 * lines(signature || '').length - 5; // nur am Ende suchen
    const i = own.findIndex((l, n) => l.start !== null && (l.text.replace(/\u00A0/g, ' ').trim() === '--' ||
      (wanted && n >= last && squash(own.slice(n).map(x => x.text).join('')) === wanted)));
    if (i >= 0) sig = own[i].start;
  }
  return { start, end, sig, quote, ownEnd: sig === null ? ownEnd : sig };
}

function editDraft(html, text, mode, signature) {
  const tokens = tokenize(html);
  const p = splitDraft(html, signature, tokens);
  const own = textToHtml(String(text).replace(/\s+$/, ''));
  const gap = '<div><br></div>';
  const previous = htmlToText(html, p.start, p.ownEnd, tokens);
  const result = { previous, hasQuote: p.quote !== null, hasSignature: p.sig !== null };
  if (mode === 'prepend') {
    result.html = html.slice(0, p.start) + own + (previous || p.ownEnd < p.end ? gap : '') + html.slice(p.start);
    return result;
  }
  // Tags, die im eigenen Text aufgehen und erst dahinter schliessen, muessen bleiben, ebenso Formatvorlagen
  const stack = [];
  let styles = '';
  for (const t of tokens) {
    if (t.start < p.start || t.start >= p.ownEnd) continue;
    if (t.type === 'raw' && t.name === 'style') styles += html.slice(t.start, t.end);
    if (t.type === 'open' || t.type === 'close') track(stack, t);
  }
  const markedSignature = p.sig !== null && html.startsWith('<br', p.sig);
  result.html = html.slice(0, p.start) + own + (p.ownEnd < p.end && !markedSignature ? gap : '') + styles +
    (p.ownEnd < p.end ? stack.map(t => html.slice(t.start, t.end)).join('') : '') + html.slice(p.ownEnd);
  return result;
}

module.exports = { decodeEntities, escapeHtml, htmlToText, textToHtml, quotable, splitDraft, editDraft, SIGNATURE_MARK };
