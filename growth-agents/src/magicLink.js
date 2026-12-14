'use strict';

/**
 * Generates a personalized FieldZenPro Magic Link (?m=<base64url>)
 * 100% compatible with fieldzenpro.com/index.html, /try, SuperAdminController, and mobile/.
 */
function generateMagicLink(lead, baseUrl = process.env.FIELDZENPRO_BASE_URL || 'https://fieldzenpro.com') {
  const payload = {
    company: (lead.companyName || '').trim(),
    contact: (lead.contactName || '').trim(),
    email: (lead.email || '').trim(),
    phone: (lead.phone || '').trim(),
    address: (lead.address || '').trim(),
    city: (lead.city || '').trim(),
    state: (lead.state || '').trim(),
    trade: (lead.tradePreset || lead.trade || 'general').trim()
  };

  const token = Buffer.from(JSON.stringify(payload), 'utf8')
    .toString('base64')
    .replace(/=+$/, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  return `${baseUrl.replace(/\/$/, '')}/?m=${token}`;
}

function decodeMagicLink(urlOrToken) {
  let token = String(urlOrToken || '').trim();
  const match = token.match(/[?&]m=([^&#]+)/);
  if (match) token = decodeURIComponent(match[1]);
  let b64 = token.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
}

module.exports = { generateMagicLink, decodeMagicLink };
