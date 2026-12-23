'use strict';

// Startet einen echten Dovecot mit eigenem Zertifikat, einen kleinen SMTP-Server und den MCP-Server mit
// nachgebautem osascript und security. Braucht root (Ports 993/465): sudo node --test tests/

const { spawn, spawnSync, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const readline = require('readline');
const tls = require('tls');

const IMAPS = 993, IMAP = 10143, SMTPS = 465, SMTP = 10587;
const PASSWORD = 'pä"s\\s wört';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function certificates(dir) {
  const run = (...a) => execFileSync('openssl', a, { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(dir + '/san', 'subjectAltName=DNS:localhost');
  run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=Test CA');
  run('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'key.pem', '-out', 'csr.pem', '-subj', '/CN=localhost');
  run('x509', '-req', '-in', 'csr.pem', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'cert.pem', '-days', '2', '-extfile', 'san');
}

async function dovecot(dir, extra) {
  spawnSync('useradd', ['--system', 'mbtest']);
  const id = f => execFileSync('id', [f, 'mbtest']).toString().trim();
  fs.mkdirSync(dir + '/mail');
  execFileSync('chown', ['mbtest', dir + '/mail']);
  fs.chmodSync(dir, 0o755);
  fs.writeFileSync(dir + '/users', ['a@example.com', 'b@example.org'].map(u => u + ':{PLAIN}' + PASSWORD + '\n').join(''));
  fs.writeFileSync(dir + '/dovecot.conf', `
protocols = imap
listen = 127.0.0.1
base_dir = ${dir}/run
log_path = ${dir}/dovecot.log
ssl = required
ssl_cert = <${dir}/cert.pem
ssl_key = <${dir}/key.pem
mail_location = maildir:${dir}/mail/%u
first_valid_uid = 1
passdb {
  driver = passwd-file
  args = scheme=PLAIN username_format=%u ${dir}/users
}
userdb {
  driver = static
  args = uid=${id('-u')} gid=${id('-g')} home=${dir}/mail/%u
}
namespace inbox {
  inbox = yes
  separator = /
  mailbox Entwürfe {
    auto = subscribe
    special_use = \\Drafts
  }
  mailbox "Sent Messages" {
    auto = subscribe
  }
}
# Keine Wartezeit nach falschen Passwoertern
service anvil {
  unix_listener anvil-auth-penalty {
    mode = 0
  }
}
service imap-login {
  inet_listener imap {
    port = ${IMAP}
  }
  inet_listener imaps {
    port = ${IMAPS}
    ssl = yes
  }
}
${extra || ''}
`);
  const p = spawn('dovecot', ['-F', '-c', dir + '/dovecot.conf'], { stdio: 'inherit' });
  for (let i = 0; i < 100; i++) {
    const up = await new Promise(r => { const s = net.connect(IMAPS, '127.0.0.1', () => { s.destroy(); r(true); }).on('error', () => r(false)); });
    if (up) return p;
    await sleep(100);
  }
  throw new Error('Dovecot did not start: ' + fs.readFileSync(dir + '/dovecot.log'));
}

// SMTP-Server, der alles protokolliert. behavior: 'ok' | 'reject' (zweiter Empfaenger) | 'drop' (Abbruch nach DATA)
function smtp(dir) {
  const state = { behavior: 'ok', mails: [], logins: [] };
  const secure = () => ({ key: fs.readFileSync(dir + '/key.pem'), cert: fs.readFileSync(dir + '/cert.pem') });
  const talk = (s, encrypted) => {
    let buf = '', prefix = '', data = null, mail = { to: [] };
    const say = l => s.write(l + '\r\n');
    const onData = d => {
      buf += d.toString('latin1');
      for (;;) {
        if (data !== null) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          mail.raw = buf.slice(0, end + 2).replace(/^\.\./gm, '.');
          buf = buf.slice(end + 5);
          data = null;
          state.mails.push(mail);
          if (state.behavior === 'drop') return s.destroy();
          say('250 2.0.0 queued');
          continue;
        }
        const eol = buf.indexOf('\r\n');
        if (eol < 0) return;
        const line = prefix + buf.slice(0, eol);
        prefix = '';
        buf = buf.slice(eol + 2);
        if (line === 'AUTH PLAIN') { say('334 '); prefix = 'AUTH PLAIN '; continue; }
        if (/^EHLO/.test(line)) s.write(encrypted ? '250-test\r\n250-SIZE 1000000\r\n250 AUTH PLAIN LOGIN\r\n' : '250-test\r\n250 STARTTLS\r\n');
        else if (line === 'STARTTLS') {
          say('220 go');
          s.removeListener('data', onData);
          const t = new tls.TLSSocket(s, Object.assign({ isServer: true }, secure()));
          t.on('error', () => {});
          return talk(t, true);
        } else if (!encrypted) say('530 Must issue STARTTLS first');
        else if (/^AUTH PLAIN /.test(line)) {
          const [, u, p] = Buffer.from(line.slice(11), 'base64').toString().split('\0');
          state.logins.push(u);
          say(p === PASSWORD ? '235 ok' : '535 authentication failed');
        } else if (/^MAIL FROM/.test(line)) { mail = { from: line, to: [] }; say('250 ok'); } else if (/^RCPT TO/.test(line)) {
          if (state.behavior === 'reject' && mail.to.length) say('550 no such user');
          else { mail.to.push(line.slice(9, -1)); say('250 ok'); }
        } else if (line === 'DATA') { data = ''; say('354 go ahead'); } else if (line === 'QUIT') { say('221 bye'); s.end(); } else say(line === 'NOOP' ? '250 ok' : '500 unknown');
      }
    };
    s.on('data', onData);
    s.on('error', () => {});
  };
  const greet = enc => s => { s.write('220 test ESMTP\r\n'); talk(s, enc); };
  state.servers = [tls.createServer(secure(), greet(true)).listen(SMTPS, '127.0.0.1'), net.createServer(greet(false)).listen(SMTP, '127.0.0.1')];
  return state;
}

const account = (email, name, ports, extra) => Object.assign({
  email, name, sender: 'Jörg Test', signature: 'Viele Grüße\nJörg',
  imap: { host: 'localhost', port: ports[0], username: email }, smtp: { host: 'localhost', port: ports[1], username: email }
}, extra);

async function start(extraDovecot) {
  const dir = fs.mkdtempSync(os.tmpdir() + '/mailbridge-');
  certificates(dir);
  const dove = await dovecot(dir, extraDovecot);
  const mailer = smtp(dir);
  const settings = dir + '/Library/Application Support/de.stuschka.mailbridge';
  fs.mkdirSync(settings, { recursive: true });
  const configure = (accounts, language) => fs.writeFileSync(settings + '/accounts.json', JSON.stringify({ language: language || 'de', accounts }));

  // osascript: schreibt Aufrufe mit und antwortet aus osa.json ({ aktion: daten | { error } | { hang } })
  fs.mkdirSync(dir + '/bin');
  fs.writeFileSync(dir + '/bin/osascript', `#!${process.execPath}
const fs = require('fs');
if (process.argv.length > 5) throw new Error('requests must not appear in the process list');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync('${dir}/osa.log', JSON.stringify(req) + '\\n');
const a = JSON.parse(fs.readFileSync('${dir}/osa.json'))[req.action];
if (a && a.hang) setTimeout(() => {}, 60000);
else console.log(JSON.stringify(a === undefined ? { ok: false, error: 'unexpected ' + req.action } : a.error ? { ok: false, error: a.error } : { ok: true, data: a }));
`);
  fs.writeFileSync(dir + '/bin/security', `#!/bin/sh
[ "$1" = find-generic-password ] && [ "$3" = de.stuschka.mailbridge ] || exit 44
cat "${dir}/secret"
`);
  fs.writeFileSync(dir + '/secret', 'b64:' + Buffer.from(PASSWORD).toString('base64') + '\n');
  ['osascript', 'security'].forEach(f => fs.chmodSync(dir + '/bin/' + f, 0o755));
  const osa = answers => fs.writeFileSync(dir + '/osa.json', JSON.stringify(Object.assign({ open_titles: [], sync_account: true }, answers)));
  osa({});

  const child = spawn(process.execPath, [path.join(__dirname, '../server/index.js')], {
    env: { PATH: dir + '/bin:' + process.env.PATH, HOME: dir, NODE_EXTRA_CA_CERTS: dir + '/ca.pem', TZ: 'Europe/Berlin', MAILBRIDGE_MAIL_WAIT: 3000 }, stdio: ['pipe', 'pipe', 'inherit']
  });
  const waiting = new Map();
  let n = 0;
  readline.createInterface({ input: child.stdout }).on('line', l => { const m = JSON.parse(l); waiting.get(m.id)(m); waiting.delete(m.id); });
  const rpc = (method, params) => new Promise(resolve => {
    waiting.set(++n, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
  });
  return {
    dir, mailer, configure, osa, rpc, child,
    osaCalls: () => fs.existsSync(dir + '/osa.log') ? fs.readFileSync(dir + '/osa.log', 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [],
    async call(name, args) {
      const { result } = await rpc('tools/call', { name, arguments: args || {} });
      if (result.isError) throw new Error(result.content[0].text);
      return JSON.parse(result.content[0].text);
    },
    async stop() {
      const code = new Promise(r => child.once('exit', r));
      child.stdin.end();
      const ended = await Promise.race([code, sleep(5000).then(() => 'hanging')]);
      child.kill();
      dove.kill();
      mailer.servers.forEach(s => s.close());
      await sleep(300);
      fs.rmSync(dir, { recursive: true, force: true });
      return ended;
    }
  };
}

module.exports = { start, account, sleep, PASSWORD, IMAPS, IMAP, SMTPS, SMTP };
