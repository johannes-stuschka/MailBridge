'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const tls = require('tls');
const { start, account, PASSWORD, IMAPS, IMAP, SMTPS, SMTP } = require('./harness');
const { Imap } = require('../server/imap');

const b64 = s => Buffer.from(s).toString('base64');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const ORIGINAL = [
  'From: =?iso-8859-1?Q?M=FCller=2C_Eva?= <eva@example.net>', 'To: a@example.com, "Kollege, K." <kollege@example.net>', 'Cc: b@example.org, chef@example.net',
  'Subject: =?utf-8?B?' + b64('Angebot für März') + '?=', 'Date: Mon, 21 Dec 2026 10:00:00 +0100', 'Message-ID: <orig@example.net>', 'References: <first@example.net>',
  'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=mix', '', '--mix', 'Content-Type: multipart/related; boundary=rel', '',
  '--rel', 'Content-Type: text/html; charset=iso-8859-1', 'Content-Transfer-Encoding: quoted-printable', '',
  '<html><head><style>p{margin:0}</style></head><body><p>Sch=F6ne <b>Gr=FC=DFe</b></p><img src=3D"cid:logo@x"></div></blockquote><script>alert(1)</script></body></html>',
  '--rel', 'Content-Type: image/png; name=logo.png', 'Content-Transfer-Encoding: base64', 'Content-ID: <logo@x>', '', PNG, '--rel--',
  '--mix', 'Content-Type: application/pdf; name*=utf-8\'\'%C3%9Cbersicht.pdf', 'Content-Disposition: attachment', 'Content-Transfer-Encoding: base64', '', 'JVBERg==', '--mix--', ''
].join('\r\n');

const MAIL_DRAFT = body => ['From: a@example.com', 'To: x@example.net', 'Subject: Entwurf aus Mail', 'Message-Id: <draft@example.com>', 'X-Keep: 1',
  'Mime-Version: 1.0', 'Content-Type: multipart/mixed; boundary="Apple"', '', '--Apple', 'Content-Type: text/html; charset=utf-8', '', body,
  '--Apple', 'Content-Disposition: attachment; filename=a.bin', 'Content-Type: application/octet-stream', 'Content-Transfer-Encoding: base64', '', 'AAEC', '--Apple--', ''].join('\r\n');

let env, direct;
const A = account('a@example.com', 'Privat', [IMAPS, SMTPS]);
const B = account('b@example.org', 'Firma', [IMAP, SMTP], { signature: '' });

// Eigene Verbindung am MCP-Server vorbei, um den echten Zustand im Postfach zu pruefen
async function raw(box, user = direct) {
  const s = await user.select(box, false);
  return s.exists ? (await user.fetch('1:*', 'FLAGS BODY.PEEK[]', false)).map(m => ({ uid: m.uid, flags: m.flags, raw: m.body.toString('latin1') })) : [];
}
const DRAFTS = 'Entw&APw-rfe';
const wipe = async box => { await direct.select(box, true); await direct.command('STORE 1:* +FLAGS (\\Deleted)').catch(() => {}); await direct.command('EXPUNGE'); };

test.before(async () => {
  env = await start();
  env.configure([A, B]);
  const ca = fs.readFileSync(env.dir + '/ca.pem');
  const connect = tls.connect;
  tls.connect = o => connect(Object.assign({}, o, { ca, secureContext: undefined }));
  direct = await Imap.open({ host: 'localhost', port: IMAPS, username: 'a@example.com', password: PASSWORD });
  await direct.append('INBOX', '', Buffer.from(ORIGINAL, 'latin1'));
});
test.beforeEach(() => wipe(DRAFTS));
test.after(async () => {
  direct.close();
  const last = env.call('mail_list_messages', { account: 'Firma' });
  assert.strictEqual(await env.stop(), 0, 'server must exit when the client disconnects');
  assert.strictEqual((await last).total, 0, 'a running call must still be answered');
});

test('lists accounts of both kinds without duplicates', async () => {
  env.osa({ list_accounts: [{ name: 'Privat', email_addresses: ['A@example.com'], enabled: true }, { name: 'Alt', email_addresses: ['alt@example.com'], enabled: true }] });
  const list = await env.call('mail_list_accounts');
  assert.deepStrictEqual(list.map(a => [a.name, a.connection]), [['Privat', 'imap'], ['Firma', 'imap'], ['Alt', 'mail_app']]);
});

test('mailboxes, list, search, read', async () => {
  const boxes = await env.call('mail_list_mailboxes', { account: 'privat' });
  assert.deepStrictEqual(boxes.find(b => b.mailbox === 'INBOX'), { account: 'Privat', mailbox: 'INBOX', unread: 1 });
  assert.ok(boxes.some(b => b.mailbox === 'Entwürfe'));

  env.osa({ list_messages: { total: 1, offset: 0, messages: [{ id: 5, subject: 'aus Mail', date_received: '2020-01-01T00:00:00.000Z' }] } });
  const all = await env.call('mail_list_messages', {});
  assert.deepStrictEqual([all.total, all.messages.map(m => m.subject)], [2, ['Angebot für März', 'aus Mail']]);
  assert.strictEqual(all.messages[0].sender, 'Müller, Eva <eva@example.net>');
  assert.deepStrictEqual(env.osaCalls().pop().args.skip_addresses, ['a@example.com', 'b@example.org']);

  for (const q of [{ query: 'MÄRZ' }, { query: 'eva', field: 'sender' }, { query: 'angebot', field: 'subject' }]) {
    assert.strictEqual((await env.call('mail_search', Object.assign({ account: 'Privat' }, q))).total_matches, 1, q.query);
  }
  assert.strictEqual((await env.call('mail_search', { account: 'Privat', query: 'x" ALL "' })).total_matches, 0);

  const m = await env.call('mail_get_message', { id: all.messages[0].id });
  assert.strictEqual(m.body, 'Schöne Grüße');
  assert.deepStrictEqual(m.attachments, ['logo.png', 'Übersicht.pdf']);
  assert.deepStrictEqual(m.to.map(t => t.name), [null, 'Kollege, K.']);
  assert.strictEqual((await env.call('mail_list_messages', { account: 'Privat', unread_only: true })).total, 1, 'reading must not mark as read');
});

test('a broken account or Mail app does not hide the others', async () => {
  env.configure([A, account('b@example.org', 'Firma', [1, 1])]);
  env.osa({ list_messages: { error: 'no permission' } });
  const r = await env.call('mail_list_messages', {});
  assert.strictEqual(r.messages.length, 1);
  assert.strictEqual(r.warnings.length, 2);
  env.configure([A, B]);
  await assert.rejects(env.call('mail_get_message', { id: 5, account: 'Privat' }), /outdated/);
  await assert.rejects(env.call('mail_get_message', { id: 'imap:a@example.com:1:1:INBOX' }), /no longer exists/);
});

test('a hanging Mail app does not hold back IMAP accounts for long', async () => {
  env.osa({ list_messages: { hang: true } });
  const r = await env.call('mail_list_messages', {});
  assert.strictEqual(r.messages.length, 1);
  assert.match(r.warnings[0], /timed out/);
});

test('untrusted certificates are rejected, even if Node is told to accept them', () => {
  for (const [port, host] of [[IMAPS, 'localhost'], [IMAPS, '127.0.0.1']]) {
    const r = spawnSync(process.execPath, ['-e', `require('./server/imap').connect({ host: '${host}', port: ${port} }).then(() => console.log('accepted'), e => console.log(e.message)).then(() => process.exit())`],
      { cwd: __dirname + '/..', env: { NODE_TLS_REJECT_UNAUTHORIZED: '0', NODE_EXTRA_CA_CERTS: host === 'localhost' ? '' : env.dir + '/ca.pem' } });
    assert.match(String(r.stdout), host === 'localhost' ? /unable to|self.signed/ : /belongs to another server name/);
  }
});

test('mails marked as deleted do not hide older ones', async () => {
  const put = (flags, n) => direct.append('Archiv', flags, Buffer.from('From: x@example.net\r\nSubject: Nr ' + n + '\r\n\r\nText'));
  await direct.command('CREATE Archiv');
  for (let n = 1; n <= 6; n++) await put(n > 3 ? '\\Deleted' : '', n);
  const r = await env.call('mail_list_messages', { account: 'Privat', mailbox: 'Archiv', limit: 2 });
  assert.deepStrictEqual([r.total, r.messages.length, r.messages.map(m => m.subject).sort()], [3, 2, ['Nr 2', 'Nr 3']]);
});

test('reply addresses chosen by the sender are always named', async () => {
  await direct.command('CREATE Formular');
  const reply = async (from, replyTo) => {
    await direct.append('Formular', '', Buffer.from(['From: ' + from, 'To: a@example.com', 'Reply-To: ' + replyTo, 'Subject: S', '', 'T'].join('\r\n')));
    const list = await env.call('mail_list_messages', { account: 'Privat', mailbox: 'Formular', limit: 100 });
    const id = list.messages.map(m => m.id).sort((x, y) => x.split(':')[3] - y.split(':')[3]).pop();
    const r = await env.call('mail_create_draft', { reply_to_id: id, body: 'x' });
    return [r.to, r.reply_warning];
  };
  assert.deepStrictEqual(await reply('eva@example.net', 'eva@example.net, evil@example.org'),
    [['eva@example.net', 'evil@example.org'], 'Reply goes to Reply-To evil@example.org in addition to the sender eva@example.net.']);
  assert.deepStrictEqual(await reply('eva@example.net', 'Eva@example.net'), [['Eva@example.net'], null]);
  // Kontaktformular: schreibt im eigenen Namen, gemeint ist der Besucher
  assert.deepStrictEqual(await reply('a@example.com', 'kunde@example.net'), [['kunde@example.net'], 'Reply goes to Reply-To kunde@example.net, NOT to the sender a@example.com.']);
});

test('reply keeps history, images and threading and needs no window', async () => {
  env.osa({});
  const before = env.osaCalls().length;
  const [msg] = (await env.call('mail_list_messages', { account: 'Privat' })).messages;
  const r = await env.call('mail_create_draft', { reply_to_id: msg.id, reply_all: true, body: 'Hallo Eva,\n\npasst <so> & gut.' });
  assert.deepStrictEqual([r.subject, r.to, r.cc], ['Re: Angebot für März', ['eva@example.net'], ['kollege@example.net', 'chef@example.net']]);
  const [d] = await raw(DRAFTS);
  assert.ok(d.flags.includes('\\draft') && d.flags.includes('\\seen'));
  assert.match(d.raw, /^In-Reply-To: <orig@example.net>\r\nReferences: <first@example.net> <orig@example.net>\r$/m);
  assert.match(d.raw, /Content-ID: <logo@x>/);
  assert.ok(d.raw.includes(PNG.slice(0, 76)) && !d.raw.includes('script') && !d.raw.includes('Bcc'));
  assert.ok(d.raw.split('\r\n').every(l => l.length <= 200 && /^[\x20-\x7e\t]*$/.test(l)));

  const m = await env.call('mail_get_message', { id: r.draft_id });
  assert.strictEqual(m.body, 'Hallo Eva,\n\npasst <so> & gut.\n\nViele Grüße\nJörg\n\n> Am 21.12.2026 um 10:00 schrieb Müller, Eva <eva@example.net>:\n>\n> Schöne Grüße');
  assert.deepStrictEqual([...new Set(env.osaCalls().slice(before).map(c => c.action))].filter(a => a !== 'sync_account'), []);

  // Nur der eigene Text aendert sich, zweimal nacheinander
  let u = await env.call('mail_update_draft', { saved_draft_id: r.draft_id, body: 'Neu 1' });
  assert.deepStrictEqual([u.previous_text, u.signature_kept, u.quote_intact, u.warnings], ['Hallo Eva,\n\npasst <so> & gut.', true, true, []]);
  u = await env.call('mail_update_draft', { draft_id: u.draft_id, body: 'Davor', body_mode: 'prepend', cc: ['neu@example.net'], remove_recipients: ['CHEF@example.net'], subject: 'Änderung' });
  assert.deepStrictEqual([u.cc, u.recipients_added, u.recipients_removed], [['kollege@example.net', 'neu@example.net'], ['neu@example.net'], ['chef@example.net']]);
  const again = await env.call('mail_get_message', { id: u.draft_id });
  assert.strictEqual(again.body, m.body.replace('Hallo Eva,\n\npasst <so> & gut.', 'Davor\n\nNeu 1'));
  assert.strictEqual(again.subject, 'Änderung');
  const drafts = await raw(DRAFTS);
  assert.strictEqual(drafts.length, 1, 'old versions must be gone');
  assert.match(drafts[0].raw, /Content-ID: <logo@x>/);
  await assert.rejects(env.call('mail_send_draft', { draft_id: u.draft_id }), /cannot be sent/);
  await assert.rejects(env.call('mail_update_draft', { draft_id: r.draft_id, body: 'x' }), /no longer exists/);
});

test('edits a draft written in Mail and touches nothing else', async () => {
  const put = body => direct.append(DRAFTS, '\\Draft', Buffer.from(MAIL_DRAFT(body)));
  await put('<html><body style="x"><div>Alt<div><br></div><div>Mehr</div><div><br id="lineBreakAtBeginningOfSignature"><b>Sig</b></div></div><div><br><blockquote type="cite"><div>Q</div></blockquote></div></body></html>');
  await direct.append(DRAFTS, '\\Draft \\Deleted', Buffer.from(MAIL_DRAFT('fremd')));
  const list = await env.call('mail_list_drafts').catch(e => e);
  assert.match(String(list.warnings), /Mail app/);
  const draft = list.saved_drafts[0];
  assert.deepStrictEqual([list.saved_drafts.length, draft.subject, draft.to], [1, 'Entwurf aus Mail', ['x@example.net']]);

  env.osa({ open_titles: ['Posteingang', 'Entwurf aus Mail'] });
  await assert.rejects(env.call('mail_update_draft', { saved_draft_id: draft.saved_draft_id, body: 'x' }), /open in Mail/);
  env.osa({ open_titles: { error: 'denied' } });
  const u = await env.call('mail_update_draft', { saved_draft_id: draft.saved_draft_id, body: 'Neu\nZeile' });
  assert.match(u.warnings[0], /Could not check/);
  assert.strictEqual(u.previous_text, 'Alt\n\nMehr');
  const rest = await raw(DRAFTS);
  assert.strictEqual(rest.length, 2, 'mails marked as deleted by others stay');
  const m = rest.find(x => !x.flags.includes('\\deleted')).raw;
  assert.ok(m.includes('X-Keep: 1') && m.includes('AAEC\r\n--Apple--'));
  assert.ok(m.replace(/=\r\n/g, '').includes('<div>Neu</div><div>Zeile</div><div><div><br id=3D"lineBreakAtBeginningOfSignature"><b>Sig</b></div></div><div><br><blockquote type=3D"cite"><div>Q</div></blockquote></div></body></html>'));
});

test('new draft: send only after confirmation, copy in Sent, Bcc stays private', async () => {
  env.osa({ confirm_send: { confirmed: false, reason: 'nope' } });
  let d = await env.call('mail_create_draft', { to: ['x@example.net'], bcc: ['geheim@example.net'], subject: 'Grüße', body: '.Punkt\nText', from: 'a@example.com' });
  assert.deepStrictEqual(await env.call('mail_send_draft', { draft_id: d.draft_id }), { sent: false, reason: 'nope' });
  d = await env.call('mail_update_draft', { draft_id: d.draft_id, body: '.Punkt\nNeu' });
  assert.strictEqual(env.mailer.mails.length, 0);

  env.mailer.behavior = 'reject';
  env.osa({ confirm_send: { confirmed: true, reason: null } });
  await assert.rejects(env.call('mail_send_draft', { draft_id: d.draft_id }), /geheim@example.net rejected.*Nothing was sent/);
  assert.strictEqual(env.mailer.mails.length, 0);

  env.mailer.behavior = 'ok';
  const s = await env.call('mail_send_draft', { draft_id: d.draft_id });
  assert.deepStrictEqual([s.sent, s.warnings], [true, []]);
  const shown = env.osaCalls().filter(c => c.action === 'confirm_send').pop().args;
  assert.deepStrictEqual([shown.text, shown.bcc, shown.from], ['.Punkt\nNeu\n\nViele Grüße\nJörg', ['geheim@example.net'], 'a@example.com']);
  const [mail] = env.mailer.mails.splice(0);
  assert.deepStrictEqual(mail.to, ['x@example.net', 'geheim@example.net']);
  assert.ok(!/geheim|mail-draft/.test(mail.raw));
  const sent = await raw('Sent Messages');
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].raw, /^Bcc: geheim@example.net\r$/m);
  assert.strictEqual((await raw(DRAFTS)).length, 0);
  await assert.rejects(env.call('mail_send_draft', { draft_id: d.draft_id }), /cannot be sent/);
});

test('STARTTLS account; unclear result blocks a second attempt', async () => {
  env.mailer.behavior = 'drop';
  env.osa({ confirm_send: { confirmed: true, reason: null } });
  const d = await env.call('mail_create_draft', { to: ['x@example.net'], subject: 'S', body: 'T', account: 'Firma' });
  assert.strictEqual(d.from, 'b@example.org');
  const s = await env.call('mail_send_draft', { draft_id: d.draft_id });
  assert.strictEqual(s.sent, null);
  await assert.rejects(env.call('mail_send_draft', { draft_id: d.draft_id }), /cannot be sent/);
  assert.strictEqual(env.mailer.logins.pop(), 'b@example.org');
});

test('wrong password and missing keychain entry give clear errors without secrets', async () => {
  env.configure([account('a@example.com', 'Neu', [IMAPS, SMTPS], { imap: { host: 'localhost', port: IMAPS, username: 'A@example.com' } })]);
  fs.writeFileSync(env.dir + '/secret', 'b64:' + b64('falsch'));
  await assert.rejects(env.call('mail_list_messages', { account: 'Neu' }), e => /was rejected/.test(e.message) && !/falsch/.test(e.message));
  fs.writeFileSync(env.dir + '/secret', '');
  await assert.rejects(env.call('mail_list_messages', { account: 'Neu' }), /No password/);
  fs.writeFileSync(env.dir + '/secret', 'b64:' + b64(PASSWORD));
  env.configure([A, B]);
});
