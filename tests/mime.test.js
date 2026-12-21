'use strict';

const test = require('node:test');
const assert = require('node:assert');
const mime = require('../server/mime');
const html = require('../server/html');
const { parseResponse, encodeMailbox, decodeMailbox } = require('../server/imap');

const mail = (...lines) => mime.parse(Buffer.from(lines.join('\r\n'), 'latin1'));

test('header words, split umlauts, wrong charset', () => {
  const two = Buffer.from('ü');
  assert.strictEqual(mime.decodeWords(`a =?utf-8?B?${two.subarray(0, 1).toString('base64')}?= =?utf-8?B?${two.subarray(1).toString('base64')}?= b`), 'a ü b');
  assert.strictEqual(mime.decodeWords('=?iso-8859-1?Q?Gr=FC=DFe_an?= dich'), 'Grüße an dich');
  assert.strictEqual(mime.decodeWords('=?nonsense?Q?x=FC?='), 'xü');
  assert.strictEqual(mime.decodeWords('roh \xfc'), 'roh ü');
  const long = 'Ä🙂 '.repeat(40).trim();
  assert.strictEqual(mime.decodeWords(mime.encodeWords(long)), long);
});

test('address lists', () => {
  assert.deepStrictEqual(mime.parseAddresses('"Müller (Firma), \\"X\\"" <a@b.de>, c@d.de (Alt Name), Team: e@f.de, <g@h.de>;, '), [
    { name: 'Müller (Firma), "X"', address: 'a@b.de' }, { name: 'Alt Name', address: 'c@d.de' }, { name: null, address: 'e@f.de' }, { name: null, address: 'g@h.de' }]);
  const a = { name: 'Jörg "Joe" Ü', address: 'j@x.de' };
  assert.deepStrictEqual(mime.parseAddresses(mime.formatAddress(a)), [a]);
  assert.strictEqual(mime.formatAddress({ name: 'A\r\nBcc: x@y.z', address: 'j@x.de' }), '"A Bcc: x@y.z" <j@x.de>');
});

test('quoted-printable survives a round trip', () => {
  const text = '.\r\nFrom x\r\nTrailing \r\n' + 'ä=🙂'.repeat(60) + '\r\n\tEnd';
  const qp = mime.encodeQP(text);
  assert.ok(qp.split('\r\n').every(l => l.length <= 76));
  assert.strictEqual(mime.textOf(mail('Content-Transfer-Encoding: quoted-printable', '', qp)), text);
});

test('broken mails do not throw', () => {
  assert.strictEqual(mime.plainText(mail('Content-Type: multipart/mixed; boundary=a', '', '--a', '', 'eins', '--a', 'Content-Type: text/html', '', '<p>zwei')), 'eins\nzwei');
  for (const m of ['', '\r\n', 'nur text', 'Content-Type: multipart/mixed', 'Content-Type: multipart/mixed; boundary=a\r\n\r\n--a', ': x\r\n\r\n']) mime.plainText(mail(m));
});

test('html to text', () => {
  const t = s => html.htmlToText(s);
  assert.strictEqual(t('<p>a&nbsp;&amp;&#8364;</p><p>b<br>c</p><ul><li>x</li><li>y</li></ul>'), 'a &€\n\nb\nc\n\n• x\n• y');
  assert.strictEqual(t('<div>sichtbar<span style="display:none">geheim</span></div><!-- k --><style>x</style>'), 'sichtbar');
  assert.strictEqual(t('x<blockquote>q<blockquote>r</blockquote></blockquote>y'), 'x\n> q\n>> r\ny');
  assert.strictEqual(html.htmlToText(html.textToHtml('a\n\n  b <c>  d')), 'a\n\n  b <c>  d');
});

test('own text is replaced, signature and history stay', () => {
  const quote = '<blockquote type="cite"><div>Q</div></blockquote>';
  const edit = (h, sig, mode) => html.editDraft(h, 'NEU', mode, sig);
  let r = edit(`<body><div>alt <b>fett</b><br>${quote}</div></body>`);
  assert.strictEqual(r.html, `<body><div>NEU</div><div><br></div><div>${quote}</div></body>`);
  assert.deepStrictEqual([r.previous, r.hasQuote, r.hasSignature], ['alt fett', true, false]);

  r = edit('<div>alt</div><div>Viele Grüße</div><div>Jörg</div>' + quote, 'Viele Grüße\nJörg');
  assert.deepStrictEqual([r.previous, r.hasSignature], ['alt', true]);
  assert.ok(html.htmlToText(r.html).startsWith('NEU\n\nViele Grüße\nJörg'));

  r = edit('<div>alt</div><div>Am 1. Mai 2026 schrieb <a href="x">E</a> &lt;e@x.de&gt;:</div><div>alter Text</div>');
  assert.strictEqual(html.htmlToText(r.html), 'NEU\n\nAm 1. Mai 2026 schrieb E <e@x.de>:\nalter Text');
  r = edit('<div>alt</div>' + quote, '', 'prepend');
  assert.strictEqual(r.html, '<div>NEU</div><div><br></div><div>alt</div>' + quote);
  assert.strictEqual(edit('').html, '<div>NEU</div>');
});

test('foreign html cannot break out of the quote', () => {
  const q = html.quotable('<html><body style="color:red"></blockquote></div><table><tr><td>x<iframe src=y></iframe></body></html>');
  assert.strictEqual(q, '<div style="color:red"><table><tr><td>x</td></tr></table></div>');
});

test('imap parsing', () => {
  assert.deepStrictEqual(parseResponse(['1 FETCH (FLAGS (\\Seen) BODY[HEADER.FIELDS (A B)] {3}', Buffer.from('a)b'), ' X "q\\"(" NIL)']),
    ['1', 'FETCH', ['FLAGS', ['\\Seen'], 'BODY[HEADER.FIELDS (A B)]', Buffer.from('a)b'), 'X', 'q"(', null]]);
  for (const n of ['Entwürfe', 'A&B', '日本語/x', '🙂']) assert.strictEqual(decodeMailbox(encodeMailbox(n)), n);
  assert.strictEqual(encodeMailbox('Entwürfe'), 'Entw&APw-rfe');
});

test('crafted mails cannot stall the server', () => {
  const n = 200000;
  const evil = ['<a "'.repeat(n), '<a x="'.repeat(n), '<b>'.repeat(n) + '</i>'.repeat(n), '&nbsp;'.repeat(n) + 'x', '<blockquote><br>'.repeat(n) + 'x', '<!--'.repeat(n), '<'.repeat(n)];
  for (const e of evil) {
    const start = Date.now();
    html.htmlToText(e);
    html.quotable(e);
    html.editDraft(e, 'x', 'replace', 'Sig');
    assert.ok(Date.now() - start < 5000, e.slice(0, 20) + ' took ' + (Date.now() - start) + ' ms');
  }
  const start = Date.now();
  mime.plainText(mail('Content-Transfer-Encoding: quoted-printable', '', ' '.repeat(n) + 'x'));
  mime.parse(Buffer.from('Content-Type: multipart/mixed; boundary=a\r\n\r\n' + '--a\r\n'.repeat(n)));
  assert.ok(Date.now() - start < 5000);
});
