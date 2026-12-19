// Adds a sign-up to a SendFox list. Used by the mini course page (/) and the free book pages (/free-book, /who-am-i-really) and the check-up (/checkup).
// Needs the SENDFOX_API_KEY environment variable on Netlify.

// Only these lists can be signed up to from this site.
// Free book lists have a required consent box; the server checks it too.
const CONSENT_LISTS = [686129, 686440, 694896];

const ALLOWED_LISTS = [
  618152, // getfastforward (5-day mini course)
  686129, // FAST Forward free book
  686440, // Who Am I Really free book
  694896, // FAST Forward check-up (/checkup)
];

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method not allowed' };
  }
  let body;
  try { body = JSON.parse(event.body); }
  catch { return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON' }) }; }

  const { email, listId, firstName, consent, report } = body;
  if (!email || !listId) {
    return { statusCode: 400, body: JSON.stringify({ error: 'email and listId required' }) };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid email address' }) };
  }
  const list = parseInt(listId, 10);
  if (!ALLOWED_LISTS.includes(list)) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Unknown list' }) };
  }
  // The free book form has a required consent box; the server checks it too.
  if (CONSENT_LISTS.includes(list) && consent !== true) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Please tick the box to agree to receive emails.' }) };
  }
  const apiKey = process.env.SENDFOX_API_KEY;
  if (!apiKey) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Server configuration error' }) };
  }

  const contact = { email, lists: [list] };
  if (firstName && String(firstName).trim()) contact.first_name = String(firstName).trim().slice(0, 100);
  // The check-up sends a short report code (answers + day). It is saved on the contact as the custom
  // field "ff_report", which the report email uses to build the link to their full report.
  const hasReport = list === 694896 && typeof report === 'string' && /^[0-9a-z]{1,3}-[0-9a-z]{1,5}$/.test(report);
  if (hasReport) contact.contact_fields = [{ name: 'ff_report', value: report }];

  try {
    const send = (c) => fetch('https://api.sendfox.com/contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify(c)
    });
    let response = await send(contact);
    // field = whether SendFox accepted the report code. If it refuses the request with the code in it,
    // sign them up without it so the sign-up itself is not lost; the page then shows the report link itself.
    let field = hasReport && response.ok;
    if (hasReport && !response.ok) {
      const plain = Object.assign({}, contact); delete plain.contact_fields;
      response = await send(plain);
    }
    const data = await response.json().catch(() => ({}));
    // 422 treated as "already exists" -- ASSUMPTION, verify against SendFox docs
    if (response.ok || response.status === 422) {
      return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ success: true, field }) };
    }
    return { statusCode: response.status, body: JSON.stringify({ error: data.message || 'Signup failed' }) };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Network error' }) };
  }
};
