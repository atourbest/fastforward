// Emails a person the link to their own full check-up report, one-to-one, with SendFox's
// transactional email API. Called by /checkup when someone finishes, so every check-up
// (retakes too) gets its own email. Nothing is stored: the code in the link carries the answers.
// Needs the SENDFOX_API_KEY environment variable on Netlify. Sender: MAIL_FROM, or Jason's verified address.
const crypto = require('crypto');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^([0-9a-z]{1,3})-([0-9a-z]{1,5})$/;
const reply = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function buildEmail(link) {
  const subject = 'Your FAST Forward report (and one thing to try)';
  const paras = [
    'Hi,',
    null, // the link line, built below
    "It's tempting to go straight to your crosses and feel bad about them. Try this instead:",
    "Pick one statement you'd like to answer differently a month from now.",
    "Then do one small thing about it today. Every cross in your report comes with something to try, so you don't have to invent it.",
    'One question: which statement did you pick? Hit reply and tell me.',
    "Over the coming weeks, I'll send you short, practical ideas on asking for and using feedback.",
    'Jason'
  ];
  const p = t => '<p style="margin:0 0 16px">' + t + '</p>';
  const html = '<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;color:#1C1A1D;max-width:560px">' +
    paras.map(t => t === null
      ? p('Here\'s your report: <strong><a href="' + link + '" style="color:#C4123F">Open my full report</a></strong>')
      : p(t.replace(/&/g, '&amp;').replace(/</g, '&lt;'))).join('') + '</div>';
  const text = paras.map(t => t === null ? "Here's your report: " + link : t).join('\n\n');
  return { subject, html, text };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });
  let body;
  try { body = JSON.parse(event.body); } catch { return reply(400, { error: 'Invalid JSON' }); }
  const email = String((body && body.email) || '').trim().slice(0, 200);
  if (!EMAIL.test(email)) return reply(400, { error: 'Invalid email address' });
  const code = String((body && body.report) || '').trim().toLowerCase();
  const m = CODE.exec(code);
  if (!m || !(parseInt(m[1], 36) < 4096)) return reply(400, { error: 'No report to send' });
  const apiKey = process.env.SENDFOX_API_KEY || process.env.SENDFOX_TOKEN;
  if (!apiKey) return reply(500, { error: 'Server configuration error' });
  const from = process.env.MAIL_FROM || 'jason@atourbestlab.com';
  // The link always points at this site's own check-up page.
  const site = (process.env.URL || 'https://fastforwardbook.netlify.app').replace(/\/$/, '');
  const link = site + '/checkup/?r=' + code;
  // One check-up sends only once, so a double tap doesn't send two. A retake has a new id, so it sends again.
  const id = String((body && body.id) || '').replace(/[^0-9a-z]/gi, '').slice(0, 20);
  const key = crypto.createHash('sha256').update(email.toLowerCase() + code + id).digest('hex');
  try {
    const res = await fetch('https://api.sendfox.com/transactional/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(Object.assign({ from, to: [email] }, buildEmail(link)))
    });
    if (res.ok) return reply(200, { success: true });
    const detail = (await res.text()).slice(0, 300);
    console.error('SendFox refused the report (' + res.status + '): ' + detail);
    return reply(502, { error: 'The report could not be sent (' + res.status + ').', detail });
  } catch (err) {
    return reply(502, { error: 'Network error' });
  }
};
