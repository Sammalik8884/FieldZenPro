'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const net = require('node:net');
const dns = require('node:dns/promises');

const publicDns = new dns.Resolver();
publicDns.setServers(['1.1.1.1', '8.8.8.8']);

const domainDnsCache = new Map();

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamailblock.com', 'sharklasers.com',
  'grr.la', 'pokemail.net', 'spam4.me', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
  'tempmail.com', 'temp-mail.org', 'temp-mail.io', '10minutemail.com', '10minutemail.net',
  'trashmail.com', 'trashmail.net', 'maildrop.cc', 'dispostable.com', 'getnada.com',
  'nada.email', 'fakeinbox.com', 'mailnesia.com', 'mohmal.com', 'throwawaymail.com',
  'mintemail.com', 'mytemp.email', 'emailondeck.com', 'burnermail.io', 'harakirimail.com',
  'mailcatch.com', 'incognitomail.org', 'jetable.org', 'kasmail.com', 'spamgourmet.com'
]);

const JUNK_OR_ASSET_SUBSTRINGS = [
  'micahrich.com', 'impallari', 'wixpress.com', 'sentry.io', 'sentry-next',
  'sentry.wixpress.com', 'godaddy.com', 'squarespace.com', 'cloudflare.com',
  'googleapis.com', 'gstatic.com', 'example.com', 'example.org', 'yourdomain',
  'domain.com', 'email.com', 'company.com', 'yoursite.com', 'website.com',
  'schema.org', 'w3.org', 'wordpress.org', 'wordpress.com', 'fontawesome',
  'bootstrap', 'latofonts', 'adobe.com', 'typekit.com', 'gravatar.com',
  '.png', '.jpg', '.jpeg', '.svg', '.webp', '.gif', '.css', '.js', '.woff', '.ttf', '@2x', '@3x'
];

const TRAP_OR_SYSTEM_LOCAL_PARTS = new Set([
  'noreply', 'no-reply', 'donotreply', 'do-not-reply', 'mailer-daemon',
  'postmaster', 'abuse', 'hostmaster', 'dmca', 'privacy', 'legal',
  'security', 'webmaster', 'root', 'bounce', 'bounces', 'devnull', 'null'
]);

const ROLE_LOCAL_PARTS = new Set([
  'info', 'contact', 'service', 'services', 'office', 'dispatch', 'admin',
  'hello', 'support', 'sales', 'estimates', 'estimating', 'quotes', 'billing',
  'accounts', 'accounting', 'customerservice', 'help', 'team', 'inquiries',
  'inquiry', 'scheduling', 'schedule', 'operations', 'jobs', 'mail', 'general'
]);

const CONSUMER_FREEMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'aol.com',
  'icloud.com', 'me.com', 'msn.com', 'live.com', 'comcast.net',
  'att.net', 'verizon.net', 'sbcglobal.net', 'cox.net', 'charter.net', 'proton.me', 'protonmail.com'
]);

const EMAIL_SYNTAX_RX = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

/**
 * Decodes Cloudflare Email Address Obfuscation (`data-cfemail="<hex>"`)
 * present in standard 200 OK HTML on many US SMB contractor websites.
 */
function decodeCfEmail(hex) {
  if (!hex || typeof hex !== 'string' || hex.length < 6 || hex.length % 2 !== 0) return '';
  try {
    const key = parseInt(hex.slice(0, 2), 16);
    if (Number.isNaN(key)) return '';
    let out = '';
    for (let i = 2; i < hex.length; i += 2) {
      const byte = parseInt(hex.slice(i, i + 2), 16);
      if (Number.isNaN(byte)) return '';
      out += String.fromCharCode(byte ^ key);
    }
    return out.trim().toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Extracts standard, mailto:, Cloudflare-encoded, and human-obfuscated
 * (`service [at] company [dot] com`) email candidates from contractor HTML.
 */
function extractCandidateEmails(rawHtml, cleanHtml, companyDomain = '') {
  const candidates = new Set();
  const raw = String(rawHtml || '');
  const clean = String(cleanHtml || '');

  // 1. mailto: links (strip ?subject=... query params)
  for (const m of raw.matchAll(/mailto:([^"'\s>?#]+)/gi)) {
    try {
      const decoded = decodeURIComponent(m[1]).trim().toLowerCase();
      if (decoded.includes('@')) candidates.add(decoded);
    } catch { /* ignore */ }
  }

  // 2. Cloudflare data-cfemail attributes in normal HTML
  for (const m of raw.matchAll(/data-cfemail=["']([0-9a-fA-F]{8,160})["']/g)) {
    const dec = decodeCfEmail(m[1]);
    if (dec && dec.includes('@')) candidates.add(dec);
  }

  // 3. Standard visible emails
  for (const m of clean.matchAll(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})\b/g)) {
    candidates.add(m[1].toLowerCase().trim());
  }

  // 4. Text-obfuscated emails: "office [at] coolairhvac [dot] com" or "info (at) domain.com"
  const visible = clean.replace(/<[^>]+>/g, ' ');
  const obfRx = /\b([a-zA-Z0-9._%+-]{1,40})\s*(?:\[at\]|\(at\)|\sat\s)\s*([a-zA-Z0-9.-]{2,50})\s*(?:(?:\[dot\]|\(dot\)|\sdot\s|\.)\s*([a-zA-Z]{2,10}))\b/gi;
  for (const m of visible.matchAll(obfRx)) {
    const rebuilt = `${m[1]}@${m[2]}.${m[3]}`.replace(/\s+/g, '').toLowerCase();
    candidates.add(rebuilt);
  }

  const filtered = [...candidates].filter((email) => {
    if (!email || email.length > 85) return false;
    if (email.includes('..')) return false;
    if (!EMAIL_SYNTAX_RX.test(email)) return false;
    if (JUNK_OR_ASSET_SUBSTRINGS.some((j) => email.includes(j))) return false;
    const local = email.split('@')[0];
    if (TRAP_OR_SYSTEM_LOCAL_PARTS.has(local)) return false;
    return true;
  });

  // Sort: 1) direct personal @companyDomain, 2) role @companyDomain, 3) contractor freemail, 4) other
  const normDom = String(companyDomain || '').toLowerCase().replace(/^www\./, '');
  filtered.sort((a, b) => {
    const rank = (e) => {
      const [loc, dom] = e.split('@');
      const isOwn = normDom && (dom === normDom || dom.endsWith('.' + normDom));
      const isRole = ROLE_LOCAL_PARTS.has(loc);
      if (isOwn && !isRole) return 0;
      if (isOwn && isRole) return 1;
      if (CONSUMER_FREEMAIL_DOMAINS.has(dom)) return 2;
      return 3;
    };
    return rank(a) - rank(b);
  });

  return filtered;
}

function fingerprintMailProvider(mxRecords) {
  if (!mxRecords || mxRecords.length === 0) return 'None';
  const top = mxRecords.map((r) => String(r.exchange || '').toLowerCase()).join(' ');
  if (/google\.com|googlemail\.com|aspmx\.l\.google/.test(top)) return 'Google Workspace';
  if (/protection\.outlook\.com|outlook\.com|office365/.test(top)) return 'Microsoft 365';
  if (/zoho\.com|zohomail/.test(top)) return 'Zoho Mail';
  if (/secureserver\.net/.test(top)) return 'GoDaddy Email';
  if (/protonmail\.ch|proton\.me/.test(top)) return 'ProtonMail';
  if (/pphosted\.com/.test(top)) return 'Proofpoint';
  if (/mimecast\.com/.test(top)) return 'Mimecast';
  if (/barracudanetworks\.com/.test(top)) return 'Barracuda';
  if (/mx\.cloudflare\.net/.test(top)) return 'Cloudflare Routing';
  if (/emailsrvr\.com/.test(top)) return 'Rackspace Email';
  if (/titan\.email/.test(top)) return 'Titan Mail';
  if (/privateemail\.com/.test(top)) return 'Namecheap PrivateEmail';
  if (/yahoodns\.net/.test(top)) return 'Yahoo Business/Mail';
  if (/ionos\.com|1and1/.test(top)) return 'IONOS Mail';
  return 'Custom Business MX';
}

async function resolveWithFallback(fnName, target) {
  try {
    return await dns[fnName](target);
  } catch {
    try {
      return await publicDns[fnName](target);
    } catch {
      return null;
    }
  }
}

async function inspectDomainMailHealth(domain) {
  const cleanDom = String(domain || '').trim().toLowerCase().replace(/^www\./, '');
  if (!cleanDom) {
    return { hasMx: false, hasA: false, hasSpf: false, hasDmarc: false, provider: 'None', primaryMx: '' };
  }
  if (domainDnsCache.has(cleanDom)) {
    return domainDnsCache.get(cleanDom);
  }

  const [mxRaw, txtRaw, dmarcRaw] = await Promise.all([
    resolveWithFallback('resolveMx', cleanDom),
    resolveWithFallback('resolveTxt', cleanDom),
    resolveWithFallback('resolveTxt', `_dmarc.${cleanDom}`)
  ]);

  const mxRecords = Array.isArray(mxRaw)
    ? mxRaw.filter((r) => r && r.exchange && r.exchange !== '.').sort((a, b) => a.priority - b.priority)
    : [];
  const hasMx = mxRecords.length > 0;

  let hasA = false;
  if (!hasMx) {
    const aRaw = await resolveWithFallback('resolve4', cleanDom);
    hasA = Array.isArray(aRaw) && aRaw.length > 0;
  }

  const flatTxt = Array.isArray(txtRaw) ? txtRaw.map((chunks) => chunks.join('')).join('\n') : '';
  const flatDmarc = Array.isArray(dmarcRaw) ? dmarcRaw.map((chunks) => chunks.join('')).join('\n') : '';

  const hasSpf = /v=spf1/i.test(flatTxt);
  const hasDmarc = /v=DMARC1/i.test(flatDmarc);
  const provider = hasMx ? fingerprintMailProvider(mxRecords) : 'None';
  const primaryMx = hasMx ? mxRecords[0].exchange : '';

  const info = { hasMx, hasA, hasSpf, hasDmarc, provider, primaryMx };
  domainDnsCache.set(cleanDom, info);
  return info;
}

/**
 * Optional non-intrusive SMTP RCPT check (3.5s timeout).
 * Many residential/cloud networks filter outbound port 25; when port 25 times out,
 * returns { status: 'skipped_port25_filtered' } without penalizing the lead.
 */
function probeSmtpRecipient(mxHost, email, timeoutMs = 3500) {
  return new Promise((resolve) => {
    if (!mxHost) return resolve({ status: 'no_mx' });
    const socket = new net.Socket();
    let step = 0;
    let buffer = '';
    let finished = false;

    const done = (result) => {
      if (finished) return;
      finished = true;
      try { socket.destroy(); } catch { /* ignore */ }
      resolve(result);
    };

    socket.setTimeout(timeoutMs);
    socket.on('timeout', () => done({ status: 'skipped_port25_filtered' }));
    socket.on('error', () => done({ status: 'skipped_port25_filtered' }));

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (!buffer.endsWith('\r\n') && !buffer.endsWith('\n')) return;
      const line = buffer.trim();
      buffer = '';
      const code = parseInt(line.slice(0, 3), 10);

      if (step === 0 && code === 220) {
        step = 1;
        socket.write('EHLO fieldzenpro.com\r\n');
      } else if (step === 1 && code >= 200 && code < 300) {
        step = 2;
        socket.write('MAIL FROM:<verify@fieldzenpro.com>\r\n');
      } else if (step === 2 && code >= 200 && code < 300) {
        step = 3;
        socket.write(`RCPT TO:<${email}>\r\n`);
      } else if (step === 3) {
        socket.write('QUIT\r\n');
        if (code >= 200 && code < 300) {
          done({ status: 'smtp_accepted', code });
        } else if (code >= 550 && code <= 554) {
          done({ status: 'smtp_rejected', code, detail: line.slice(0, 120) });
        } else {
          done({ status: 'smtp_inconclusive', code });
        }
      } else {
        done({ status: 'smtp_inconclusive', code });
      }
    });

    try {
      socket.connect(25, mxHost);
    } catch {
      done({ status: 'skipped_port25_filtered' });
    }
  });
}

/**
 * Full multi-layer email validation & scoring (0–100).
 * @param {string} rawEmail
 * @param {object} opts { companyDomain, foundOnSite, smtpProbe }
 */
async function validateEmail(rawEmail, opts = {}) {
  const email = String(rawEmail || '').trim().toLowerCase().replace(/^mailto:/, '').split('?')[0];
  const companyDomain = String(opts.companyDomain || '').trim().toLowerCase().replace(/^www\./, '');
  const foundOnSite = opts.foundOnSite !== false;
  const enableSmtp = Boolean(opts.smtpProbe || String(process.env.ENABLE_SMTP_PROBE || '').toLowerCase() === 'true');

  if (!email) {
    return {
      email: '',
      valid: false,
      deliverable: false,
      score: 0,
      tier: 'No Email',
      statusLabel: 'No Email Listed',
      mxActive: 'No',
      provider: 'None',
      spfActive: 'No',
      reason: 'empty'
    };
  }

  if (!EMAIL_SYNTAX_RX.test(email) || email.includes('..') || email.length > 85) {
    return {
      email,
      valid: false,
      deliverable: false,
      score: 0,
      tier: 'Invalid',
      statusLabel: 'Rejected (Invalid Syntax)',
      mxActive: 'No',
      provider: 'None',
      spfActive: 'No',
      reason: 'invalid_syntax'
    };
  }

  if (JUNK_OR_ASSET_SUBSTRINGS.some((j) => email.includes(j))) {
    return {
      email,
      valid: false,
      deliverable: false,
      score: 0,
      tier: 'Invalid',
      statusLabel: 'Rejected (Template/Asset Address)',
      mxActive: 'No',
      provider: 'None',
      spfActive: 'No',
      reason: 'junk_template_domain'
    };
  }

  const [localPart, emailDomain] = email.split('@');

  if (DISPOSABLE_DOMAINS.has(emailDomain)) {
    return {
      email,
      valid: false,
      deliverable: false,
      score: 0,
      tier: 'Invalid',
      statusLabel: 'Rejected (Disposable Domain)',
      mxActive: 'No',
      provider: 'Disposable',
      spfActive: 'No',
      reason: 'disposable_domain'
    };
  }

  if (TRAP_OR_SYSTEM_LOCAL_PARTS.has(localPart)) {
    return {
      email,
      valid: false,
      deliverable: false,
      score: 10,
      tier: 'Invalid',
      statusLabel: 'Rejected (No-Reply / System Trap)',
      mxActive: 'No',
      provider: 'None',
      spfActive: 'No',
      reason: 'system_noreply_trap'
    };
  }

  const dnsHealth = await inspectDomainMailHealth(emailDomain);
  if (!dnsHealth.hasMx) {
    return {
      email,
      valid: false,
      deliverable: false,
      score: dnsHealth.hasA ? 25 : 0,
      tier: 'Invalid',
      statusLabel: 'Rejected (No Active MX Server)',
      mxActive: 'No',
      provider: 'None',
      spfActive: dnsHealth.hasSpf ? 'Yes' : 'No',
      reason: 'no_mx_record'
    };
  }

  const isRole = ROLE_LOCAL_PARTS.has(localPart);
  const isFreemail = CONSUMER_FREEMAIL_DOMAINS.has(emailDomain);
  const matchesCompany = Boolean(companyDomain && (emailDomain === companyDomain || emailDomain.endsWith('.' + companyDomain)));

  let score = 55; // Base for live MX record
  if (foundOnSite) score += 22;
  if (matchesCompany) score += 10;
  if (!isRole && !isFreemail) score += 8;
  if (isFreemail && foundOnSite) score += 6; // Many real 1-5 truck US contractors use @gmail/@yahoo on their site
  if (dnsHealth.hasSpf) score += 4;
  if (dnsHealth.hasDmarc) score += 3;
  if (!foundOnSite && isRole) score = Math.min(score, 68); // Role fallback pattern (e.g. info@domain)

  let smtpResult = { status: 'not_requested' };
  if (enableSmtp && dnsHealth.primaryMx) {
    smtpResult = await probeSmtpRecipient(dnsHealth.primaryMx, email);
    if (smtpResult.status === 'smtp_rejected') {
      return {
        email,
        valid: false,
        deliverable: false,
        score: 15,
        tier: 'Invalid',
        statusLabel: `Rejected (SMTP 550 Mailbox Missing)`,
        mxActive: 'Yes',
        provider: dnsHealth.provider,
        spfActive: dnsHealth.hasSpf ? 'Yes' : 'No',
        smtpStatus: smtpResult.status,
        reason: 'smtp_550_rejected'
      };
    }
    if (smtpResult.status === 'smtp_accepted') {
      score += 5;
    }
  }

  score = Math.max(0, Math.min(99, score));
  const deliverable = score >= 60;

  let tier = 'Grade C';
  let statusLabel = 'MX-Active Role Pattern (Web Form Site)';
  if (foundOnSite && !isRole) {
    tier = 'Grade A';
    statusLabel = isFreemail
      ? `Verified On-Site (${dnsHealth.provider} Inbox)`
      : `Verified Direct (${dnsHealth.provider})`;
  } else if (foundOnSite && isRole) {
    tier = 'Grade B';
    statusLabel = `Verified On-Site Role (${dnsHealth.provider})`;
  } else {
    tier = 'Grade C';
    statusLabel = `MX+SPF Pattern (${dnsHealth.provider})`;
  }

  return {
    email,
    valid: true,
    deliverable,
    score,
    tier,
    statusLabel,
    mxActive: 'Yes',
    provider: dnsHealth.provider,
    primaryMx: dnsHealth.primaryMx,
    spfActive: dnsHealth.hasSpf ? 'Yes' : 'No',
    dmarcActive: dnsHealth.hasDmarc ? 'Yes' : 'No',
    isRole,
    foundOnSite,
    smtpStatus: smtpResult.status,
    reason: 'ok'
  };
}

/**
 * Picks the highest-scoring deliverable email from on-site candidates,
 * or falls back cleanly to MX-verified `info@<domain>` if the site only has a web form.
 */
async function selectAndValidateBestEmail(candidates, companyDomain, opts = {}) {
  for (const cand of candidates) {
    const res = await validateEmail(cand, { companyDomain, foundOnSite: true, smtpProbe: opts.smtpProbe });
    if (res.deliverable) return res;
  }

  const cleanDom = String(companyDomain || '').trim().toLowerCase().replace(/^www\./, '');
  if (cleanDom) {
    const domHealth = await inspectDomainMailHealth(cleanDom);
    if (domHealth.hasMx) {
      return validateEmail(`info@${cleanDom}`, { companyDomain: cleanDom, foundOnSite: false, smtpProbe: opts.smtpProbe });
    }
  }

  return {
    email: '',
    valid: false,
    deliverable: false,
    score: 0,
    tier: 'No Email',
    statusLabel: 'No Active MX / Web Form Only',
    mxActive: 'No',
    provider: 'None',
    spfActive: 'No',
    reason: 'none_found'
  };
}

// Standalone CLI runner:
//   node src/emailValidator.js --email info@acumenserviceco.com
//   node src/emailValidator.js   (validates entire output/us_field_service_leads.json vault)
async function runCli() {
  const args = process.argv.slice(2);
  const emailIdx = args.indexOf('--email');
  const singleEmail = emailIdx !== -1 && args[emailIdx + 1] ? args[emailIdx + 1].trim() : '';
  const smtpProbe = args.includes('--smtp-probe');

  if (singleEmail) {
    const dom = singleEmail.split('@')[1] || '';
    const res = await validateEmail(singleEmail, { companyDomain: dom, foundOnSite: true, smtpProbe });
    console.log('=== FieldZenPro Multi-Layer Email Validator ===');
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  const outputDir = path.join(__dirname, '..', 'output');
  const jsonPath = path.join(outputDir, 'us_field_service_leads.json');
  const reportPath = path.join(outputDir, 'email_validation_report.json');

  if (!fs.existsSync(jsonPath)) {
    console.log('No leads JSON found yet at', jsonPath, '— run `npm run agent1` first.');
    return;
  }

  const leads = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  console.log(`=== Validating ${leads.length} US SMB Lead Emails (DNS MX + SPF + DMARC + Trap Filter) ===`);

  let deliverableCount = 0;
  let gradeACount = 0;
  let gradeBCount = 0;
  let gradeCCount = 0;
  let rejectedCount = 0;
  const details = [];

  for (const lead of leads) {
    let dom = '';
    try { dom = new URL(lead.website).hostname.replace(/^www\./i, ''); } catch { /* ignore */ }
    const foundOnSite = !/Pattern|Web Form/i.test(lead.emailStatus || '');
    const v = await validateEmail(lead.email, { companyDomain: dom, foundOnSite, smtpProbe });

    lead.emailStatus = v.statusLabel;
    lead.mxActive = v.mxActive;
    lead.emailScore = v.score;
    lead.emailTier = v.tier;
    lead.mailProvider = v.provider;
    lead.spfActive = v.spfActive;

    if (v.deliverable) {
      deliverableCount++;
      if (v.tier === 'Grade A') gradeACount++;
      else if (v.tier === 'Grade B') gradeBCount++;
      else gradeCCount++;
    } else {
      rejectedCount++;
    }
    details.push({ companyName: lead.companyName, website: lead.website, ...v });
  }

  fs.writeFileSync(jsonPath, JSON.stringify(leads, null, 2), 'utf8');
  const summary = {
    validatedAt: new Date().toISOString(),
    totalLeads: leads.length,
    deliverableCount,
    gradeADirect: gradeACount,
    gradeBRoleVerified: gradeBCount,
    gradeCMxFallback: gradeCCount,
    rejectedOrUndeliverable: rejectedCount,
    details
  };
  fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2), 'utf8');

  console.log(`Validation Complete -> Deliverable: ${deliverableCount}/${leads.length} (Grade A: ${gradeACount}, Grade B: ${gradeBCount}, Grade C: ${gradeCCount}, Rejected: ${rejectedCount})`);
  console.log(`Saved full validation report to: ${reportPath}`);
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('Email Validator error:', err);
    process.exit(1);
  });
}

module.exports = {
  decodeCfEmail,
  extractCandidateEmails,
  inspectDomainMailHealth,
  validateEmail,
  selectAndValidateBestEmail
};
