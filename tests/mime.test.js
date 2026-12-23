'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const net = require('node:net');
const mime = require('../server/mime');
const html = require('../server/html');
const { stripInvisible } = require('../server/text');
const { preview } = require('../server/confirm');
const { Imap, upgrade, parseResponse, encodeMailbox, decodeMailbox } = require('../server/imap');

const mail = (...lines) => mime.parse(Buffer.from(lines.join('\r\n'), 'latin1'));

test('header words, split umlauts, wrong charset', () => {
  const two = Buffer.from('ü');
  assert.strictEqual(mime.decodeWords(`a =?utf-8?B?${two.subarray(0, 1).toString('base64')}?= =?utf-8?B?${two.subarray(1).toString('base64')}?= b`), 'a ü b');
  assert.strictEqual(mime.decodeWords('=?iso-8859-1?Q?Gr=FC=DFe_an?= dich'), 'Grüße an dich');
  assert.strictEqual(mime.decodeWords('=?nonsense?Q?x=FC?='), 'xü');
  assert.strictEqual(mime.decodeWords('roh \xfc'), 'roh ü');
  const raw = mail('Subject: ' + Buffer.from('Für Novità').toString('latin1') + ' ', 'From: ' + Buffer.from('Voilà').toString('latin1') + ' <a@b.de>', '', '');
  assert.strictEqual(mime.decodeWords(mime.header(raw, 'Subject')), 'Für Novità');
  assert.strictEqual(mime.parseAddresses(mime.header(raw, 'From'))[0].name, 'Voilà');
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

test('joined emojis stay whole, hidden characters go', () => {
  for (const s of ['👩\u200D💻', '👩🏽\u200D🚀', '❤️\u200D🔥', '👨\u200D👩\u200D👧']) assert.strictEqual(stripInvisible(s), s);
  assert.strictEqual(stripInvisible('a\u200Db👩\u200D\u200D\u200Bc\u200D💻'), 'ab👩c💻');
});

test('send preview is complete or refused', () => {
  const mail = { from: 'a@b.de', to: ['c@d.de'], cc: [], bcc: [], subject: 'S', text: 'Hallo  \u200BWelt\r\n\n\n\nEnde', attachments: 1 };
  assert.match(preview(mail), /⚠ 1 invisible control characters in the text\n⚠ 1 attachment\n\nFrom: a@b.de\nTo: c@d.de\nSubject: S\n\n--- Text \(complete, 16 characters\) ---\nHallo Welt\n\nEnde$/);
  assert.throws(() => preview(Object.assign({}, mail, { text: 'x'.repeat(1501) })), /too long/);
  assert.throws(() => preview(Object.assign({}, mail, { text: 'x\n'.repeat(36) })), /too long/);
  assert.throws(() => preview(Object.assign({}, mail, { to: Array(31).fill('c@d.de') })), /More than 30/);
});

test('missing end tags', () => {
  assert.strictEqual(html.htmlToText('<p style="display:none">pre<p>Real text<p>more'), 'Real text\n\nmore');
  assert.strictEqual(html.htmlToText('<p style="display:none"><b>x<div>real</b></div>'), 'real');
  assert.strictEqual(html.htmlToText('<div style="display:none"><p>x<p>y</div>z'), 'z');
  assert.strictEqual(html.htmlToText('<table><tr><td>a<td>b<tr><td style="display:none">x<td>c</table>end'), 'a b\nc\n\nend');
  assert.strictEqual(html.htmlToText('<ul><li>a<li>b<ul><li>c</ul><li>d</ul>'), '• a\n• b\n• c\n\n• d');
});

test('draft inside <pre>', () => {
  const r = html.editDraft('<pre>alter Text\nzwei\n-- \nSig</pre>', 'NEU', 'replace', '');
  assert.deepStrictEqual([r.previous, r.hasSignature, html.htmlToText(r.html)], ['alter Text\nzwei', true, 'NEU\n\n--\nSig']);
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

// Verbindung ohne Netz: answer bekommt die Kennung des Befehls und liefert die Antwort in Stuecken
function fakeImap(answer) {
  const c = new Imap('test');
  const socket = Object.assign(new EventEmitter(), {
    setNoDelay() {}, destroy() {},
    async write(d) { for (const part of answer(String(d).split(' ')[0])) { await new Promise(r => setTimeout(r, 60)); socket.emit('data', Buffer.from(part)); } }
  });
  c.attach(socket);
  return c;
}

test('flag changes of other mails do not end up in the result', async () => {
  const c = fakeImap(tag => ['* 12 FETCH (UID 40 FLAGS (\\Seen))\r\n* 3 FETCH (UID 7 FLAGS ())\r\n* 3 FETCH (UID 7 BODY[] {2}\r\nhi)\r\n' + tag + ' OK done\r\n']);
  const mails = await c.fetch(7, 'FLAGS BODY.PEEK[]');
  assert.deepStrictEqual(mails.find(m => m.uid === 7), { uid: 7, flags: [], body: Buffer.from('hi') });
  assert.strictEqual(mails.find(m => m.uid === 40).body, undefined);
});

test('a slow download is not cut off, a silent server is', async () => {
  const slow = fakeImap(tag => ['* 1 FETCH (UID 1 BODY[] {5}\r\n', 'a', 'b', 'c', 'd', 'e', ')\r\n' + tag + ' OK\r\n']);
  const r = await slow.command('FETCH', { timeout: 200 }); // zusammen laenger als 200 ms, aber nie so lange still
  assert.strictEqual(r.untagged.length, 1);
  await assert.rejects(fakeImap(() => []).command('NOOP', { timeout: 100 }), /did not answer in time/);

  const server = net.createServer(() => {}).listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  const socket = net.connect(server.address().port, '127.0.0.1');
  await assert.rejects(upgrade(socket, 'test', 200), /timed out/);
  server.close();
});

test('crafted mails cannot stall the server', () => {
  const n = 200000;
  const time = fn => { const start = Date.now(); fn(); return Date.now() - start; };
  // Eine feste Grenze allein scheitert auf langsamen CI-Rechnern. Dort zaehlt, dass viermal so viel Text nicht viel mehr als viermal so lange dauert.
  const fast = (label, run) => {
    if (time(() => run(n)) < 5000) return;
    // Bestwert aus drei Laeufen: einzelne Aussetzer des Rechners zaehlen nicht
    const best = k => Math.min(...[1, 2, 3].map(() => time(() => run(k))));
    const ms = best(n), quarter = best(n / 4);
    assert.ok(ms < quarter * 8, label + ' took ' + ms + ' ms, a quarter of it ' + quarter + ' ms');
  };
  const evil = [
    k => '<a "'.repeat(k), k => '<a x="'.repeat(k), k => '<b>'.repeat(k) + '</i>'.repeat(k), k => '&nbsp;'.repeat(k) + 'x',
    k => '<blockquote><br>'.repeat(k) + 'x', k => '<!--'.repeat(k), k => '<'.repeat(k),
  ];
  for (const e of evil) {
    fast(e(1), k => {
      html.htmlToText(e(k));
      html.quotable(e(k));
      html.editDraft(e(k), 'x', 'replace', 'Sig');
    });
  }
  assert.ok(html.htmlToText('<blockquote><br>'.repeat(n) + 'x').length < 25 * n, 'nested quotes must not blow up the text');
  fast('mime', k => {
    mime.plainText(mail('Content-Transfer-Encoding: quoted-printable', '', ' '.repeat(k) + 'x'));
    mime.parse(Buffer.from('Content-Type: multipart/mixed; boundary=a\r\n\r\n' + '--a\r\n'.repeat(k)));
  });
});
