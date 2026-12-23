'use strict';

// Text aufraeumen. mail.jxa.js hat eigene Fassungen davon, weil osascript keine Module laden kann.

// Unsichtbare/Steuerzeichen, mit denen sich Text verstecken oder umdrehen laesst, dazu Unicode-Tags ("ASCII smuggling")
// Ausnahme: das Bindezeichen U+200D zwischen zwei Emojis (Frau + Laptop = Programmiererin)
const INVIS = /(?<![\p{Extended_Pictographic}\uFE0F\u{1F3FB}-\u{1F3FF}])\u200D|\u200D(?!\p{Extended_Pictographic})|[\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]|[\u{E0000}-\u{E01EF}]/gu;

const stripInvisible = s => String(s).replace(INVIS, '');
const countInvisible = s => (String(s).match(INVIS) || []).length;
const lines = s => String(s).replace(/\r\n?|[\u2028\u2029\u0085\u000B\u000C]/g, '\n').split('\n');

// Leerzeichen und Tabs am Ende entfernen. Ohne Regex: der braeuchte bei praeparierten Mails sehr lange.
function trimRight(s) {
  let n = s.length;
  while (n && (s[n - 1] === ' ' || s[n - 1] === '\t' || s[n - 1] === '\u00A0')) n--;
  return s.slice(0, n);
}

function normalizeText(s) {
  return lines(stripInvisible(s).replace(/\uFFFC/g, ''))
    .map(trimRight).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Zum Vergleichen: ohne jeden Leerraum
const squash = s => stripInvisible(s).replace(/[\s\uFFFC]+/g, '');

// Fuer Kopfzeilen: eine Zeile, keine Steuerzeichen
const oneLine = s => stripInvisible(s).replace(/[\u0000-\u001F\u007F\u0085\u2028\u2029]+/g, ' ').trim();

// Zeilen, mit denen der zitierte Verlauf bzw. eine weitergeleitete Mail beginnt
const QUOTE_START = [
  /^\s*Am .{4,160} schrieb .{1,300}:\s*$/,
  /^\s*On .{4,200} wrote:\s*$/,
  /^\s*Le .{4,200} a [ée]crit\s*:\s*$/,
  /^\s*El .{4,200} escribi[óo]\s*:\s*$/,
  /^\s*Il giorno .{4,200} ha scritto\s*:\s*$/,
  /^\s*(Anfang der weitergeleiteten (E-Mail|Nachricht)|Begin forwarded message)\s*:\s*$/i,
  /^\s*-{2,}\s*(Urspr(ü|ue)ngliche Nachricht|Original Message|Weitergeleitete Nachricht|Forwarded message)\s*-{2,}\s*$/i
];
const startsQuote = line => QUOTE_START.some(re => re.test(line));

module.exports = { stripInvisible, countInvisible, normalizeText, trimRight, lines, squash, oneLine, startsQuote };
