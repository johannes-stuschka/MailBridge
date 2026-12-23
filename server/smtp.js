'use strict';

const { connect, upgrade, uploadTime, directTls, clean } = require('./imap');

// Verschickt eine fertige Mail (nur ASCII). Fehler vor der Annahme: nichts gesendet. Bricht die Verbindung erst nach der
// Uebergabe ab, ist das Ergebnis offen; dann traegt der Fehler "unknown".
async function sendMail({ host, port, username, password }, from, recipients, raw) {
  let socket = await connect({ host, port });
  let buffer = '', waiting = null, broken = null;
  const settle = () => {
    if (!waiting) return;
    const m = /^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\r?\n/.exec(buffer);
    if (!m && !broken) return;
    const w = waiting;
    waiting = null;
    clearTimeout(w.timer);
    if (!m) return w.reject(broken);
    buffer = buffer.slice(m[0].length);
    w.resolve({ code: Number(m[1]), text: m[0] });
  };
  const attach = s => {
    s.on('data', d => { buffer += d.toString('latin1'); settle(); });
    s.on('error', e => { broken = e; settle(); });
    s.on('close', () => { broken = broken || new Error('Connection to ' + host + ' was closed.'); settle(); });
  };
  const reply = (timeout = 60000) => new Promise((resolve, reject) => {
    waiting = { resolve, reject, timer: setTimeout(() => { broken = new Error(host + ' did not answer in time.'); settle(); }, timeout) };
    settle();
  });
  const say = async (line, ok, what) => {
    if (line !== null) socket.write(line + '\r\n');
    const r = await reply();
    if (Math.floor(r.code / 100) !== ok) throw new Error(what + ': ' + clean(r.text));
    return r;
  };
  const hello = () => say('EHLO [127.0.0.1]', 2, 'Server refused the connection');

  attach(socket);
  try {
    await say(null, 2, 'Server refused the connection');
    let features = (await hello()).text;
    if (!directTls(port)) {
      await say('STARTTLS', 2, 'Server does not offer encryption');
      socket.removeAllListeners();
      buffer = '';
      socket = await upgrade(socket, host);
      attach(socket);
      features = (await hello()).text;
    }
    const rejected = 'Login to ' + host + ' was rejected. Check user name and password in MailBridge';
    if (/^250[ -]AUTH[ =].*\bPLAIN\b/im.test(features)) {
      await say('AUTH PLAIN ' + Buffer.from('\0' + username + '\0' + password).toString('base64'), 2, rejected);
    } else {
      await say('AUTH LOGIN', 3, rejected);
      await say(Buffer.from(username).toString('base64'), 3, rejected);
      await say(Buffer.from(password).toString('base64'), 2, rejected);
    }
    await say('MAIL FROM:<' + from + '>', 2, 'Sender rejected');
    // Alle oder keiner: lehnt der Server einen Empfaenger ab, geht die Mail an niemanden
    for (const r of recipients) await say('RCPT TO:<' + r + '>', 2, 'Recipient ' + r + ' rejected');
    await say('DATA', 3, 'Mail rejected');
    const data = raw.toString('latin1').replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..').replace(/(?:\r\n)*$/, '\r\n');
    socket.write(Buffer.from(data + '.\r\n', 'latin1'));
    let r;
    try {
      r = await reply(uploadTime(data.length));
    } catch (e) {
      e.unknown = true;
      throw e;
    }
    if (r.code < 200 || r.code > 299) throw new Error('Mail rejected: ' + clean(r.text));
    socket.write('QUIT\r\n');
  } finally {
    socket.end();
    setTimeout(() => socket.destroy(), 1000).unref();
  }
}

module.exports = { sendMail };
