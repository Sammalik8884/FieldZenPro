'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const net = require('node:net');
const dns = require('node:dns/promises');

const publicDns = new dns.Resolver();
publicDns.setServers(['1.1.1.1', '8.8.8.8']);

const domainDnsCache = new Map();
const mxHostIpCache = new Map();

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamailblock.com', 'sharklasers.com',
  'grr.la', 'pokemail.net', 'spam4.me', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
  'tempmail.com', 'temp-mail.org', 'temp-mail.io', '10minutemail.com', '10minutemail.net',
  'trashmail.com', 'trashmail.net', 'maildrop.cc', 'dispostable.com', 'getnada.com',
  'nada.email', 'fakeinbox.com', 'mailnesia.com', 'mohmal.com', 'throwawaymail.com',
  'mintemail.com', 'mytemp.email', 'emailondeck.com', 'burnermail.io', 'harakirimail.com',
  'mailcatch.com', 'incognitomail.org', 'jetable.org', 'kasmail.com', 'spamgourmet.com',
  'mailpoof.com', 'tempail.com', 'moakt.com', 'tmailor.com', 'emailfake.com'
]);

const JUNK_OR_ASSET_SUBSTRINGS = [
  'micahrich.com', 'impallari', 'wixpress.com', 'sentry.io', 'sentry-next',
  'sentry.wixpress.com', 'ingest.sentry', 'godaddy.com', 'squarespace.com', 'cloudflare.com',
  'googleapis.com', 'gstatic.com', 'example.com', 'example.org', 'example.net', 'yourdomain',
  'domain.com', 'email.com', 'company.com', 'yoursite.com', 'website.com', 'mysite.com',
  'schema.org', 'w3.org', 'wordpress.org', 'wordpress.com', 'fontawesome', 'latofonts',
  'bootstrap', 'adobe.com', 'typekit.com', 'gravatar.com', 'broofa.com', 'jsdelivr.net',
  'unpkg.com', 'cdnjs.cloudflare', 'googleusercontent.com', 'doubleclick.net',
  '.png', '.jpg', '.jpeg', '.svg', '.webp', '.gif', '.css', '.js', '.woff', '.woff2', '.ttf',
  '.eot', '.mp4', '.pdf', '.xml', '.json', '.php', '.html', '.htm', '.aspx', '@2x', '@3x'
];

// Third-party marketing agencies, website builders, review widgets & FSM SaaS vendors
// whose support/footer emails sometimes appear in contractor HTML source
const AGENCY_AND_VENDOR_DOMAINS = [
  'scorpion.co', 'scorpiondesign.com', 'footbridgemedia.com', 'ryno.com', 'rynoss.com',
  'bluecorona.com', 'polarismarketing.com', 'leadsnearby.com', 'townsquareinteractive.com',
  'townsquaremedia.com', 'hibu.com', 'thryv.com', 'yp.com', 'dexmedia.com', 'reachlocal.com',
  'localiq.com', 'gannett.com', 'soci.ai', 'podium.com', 'birdeye.com', 'broadly.com',
  'chiirp.com', 'scheduleengine.com', 'apexchat.com', 'livechatinc.com', 'intercom.io',
  'zendesk.com', 'freshdesk.com', 'hubspot.com', 'mailchimp.com', 'constantcontact.com',
  'klaviyo.com', 'sendgrid.net', 'servicetitan.com', 'housecallpro.com', 'getjobber.com',
  'jobber.com', 'workiz.com', 'fieldedge.com', 'servicefusion.com', 'gorilladesk.com',
  'fieldpulse.com', 'kickserv.com', 'simprogroup.com', 'wix.com', 'wixsite.com',
  'weebly.com', 'secureserver.net', 'wpengine.com', 'elementor.com', 'elegantthemes.com',
  'divi.com', 'kinsta.com', 'flywheel.com', 'pantheonsite.io', 'netlify.app', 'vercel.app',
  'shopify.com', 'myshopify.com', 'bigcommerce.com', 'callrail.com', 'marchex.com',
  'invoca.com', 'whatconverts.com', 'nicejob.co', 'nicejob.com', 'nearbynow.co',
  'PulseM.me', 'pulsem.me', 'reviewbuzz.com', 'customerlobby.com', 'surefirelocal.com',
  'plumberseo.net', 'hvacseo.net', 'contractor2020.com', 'sparkmarketer.com',
  'hookagency.com', 'lemonseedmarketing.com', 'rivaldigital.com', 'mediagale.com',
  'hugedomains.com', 'afternic.com', 'dan.com', 'sedo.com', 'networksolutions.com',
  'google.com', 'facebook.com', 'instagram.com', 'yelp.com', 'bbb.org', 'angi.com',
  'angieslist.com', 'homeadvisor.com', 'thumbtack.com', 'nextdoor.com', 'porch.com'
];

const TRAP_OR_SYSTEM_LOCAL_PARTS = new Set([
  'noreply', 'no-reply', 'donotreply', 'do-not-reply', 'mailer-daemon',
  'postmaster', 'abuse', 'hostmaster', 'dmca', 'privacy', 'legal', 'compliance', 'gdpr',
  'accessible', 'accessibility', 'ada', 'copyright', 'trademark',
  'hr', 'humanresources', 'careers', 'career', 'job', 'recruiting', 'recruitment', 'applicant', 'applicants', 'employment',
  'ap', 'accountspayable', 'accounts_payable', 'jobs-apply', 'press', 'investor', 'investors',
  'security', 'webmaster', 'root', 'bounce', 'bounces', 'devnull', 'null', 'spam',
  'unsubscribe', 'optout', 'opt-out', 'automated', 'notifications', 'notification',
  'alert', 'alerts', 'system', 'daemon', 'placeholder', 'example', 'test', 'testing',
  'yourname', 'name', 'firstname', 'lastname', 'username', 'user', 'someone',
  'youremail', 'johndoe', 'janedoe', 'john.doe', 'jane.doe', 'sample', 'demo'
]);

const ROLE_LOCAL_PARTS = new Set([
  'info', 'contact', 'service', 'services', 'office', 'dispatch', 'admin',
  'hello', 'support', 'sales', 'estimates', 'estimating', 'quotes', 'billing',
  'accounts', 'accounting', 'customerservice', 'customer.service', 'help', 'team',
  'inquiries', 'inquiry', 'scheduling', 'schedule', 'operations', 'jobs', 'mail',
  'general', 'reception', 'frontdesk', 'contactus', 'customercare', 'care'
]);

const CONSUMER_FREEMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'aol.com',
  'icloud.com', 'me.com', 'mac.com', 'msn.com', 'live.com', 'comcast.net',
  'att.net', 'verizon.net', 'sbcglobal.net', 'cox.net', 'charter.net',
  'proton.me', 'protonmail.com', 'earthlink.net', 'bellsouth.net', 'windstream.net',
  'frontier.com', 'optimum.net', 'spectrum.net', 'twc.com', 'roadrunner.com',
  'ymail.com', 'rocketmail.com', 'centurylink.net', 'embarqmail.com', 'ptd.net',
  'optonline.net', 'netzero.net', 'juno.com', 'usa.com'
]);

const VALID_TLDS = new Set([
  'com', 'net', 'org', 'us', 'co', 'biz', 'info', 'io', 'me', 'pro',
  'services', 'service', 'plumbing', 'heating', 'cooling', 'contractors', 'contractor',
  'repair', 'electric', 'electrical', 'energy', 'solar', 'tech', 'llc', 'inc',
  'online', 'site', 'website', 'shop', 'work', 'cc', 'tv', 'air', 'care',
  'solutions', 'company', 'group', 'systems', 'team', 'zone', 'today', 'world',
  'center', 'support', 'email', 'construction', 'builders', 'house', 'homes', 'home',
  'local', 'direct', 'expert', 'experts', 'guru', 'plus', 'one', 'now', 'ac'
]);

// Generic trade/business words excluded when checking brand-stem ownership between two domains
const GENERIC_TRADE_TOKENS = new Set([
  'plumbing', 'plumber', 'plumbers', 'heating', 'cooling', 'hvac', 'air', 'conditioning',
  'electric', 'electrical', 'electrician', 'mechanical', 'service', 'services', 'repair',
  'repairs', 'home', 'homes', 'commercial', 'residential', 'contractor', 'contractors',
  'contracting', 'company', 'corp', 'inc', 'llc', 'group', 'solutions', 'systems',
  'appliance', 'garage', 'door', 'doors', 'overhead', 'pest', 'control', 'roofing',
  'roofer', 'drain', 'drains', 'septic', 'sewer', 'water', 'heater', 'furnace',
  'refrigeration', 'generator', 'generators', 'engine', 'equipment', 'mobile',
  'pros', 'pro', 'plus', 'best', 'quality', 'premier', 'first', 'all', 'city',
  'metro', 'county', 'state', 'american', 'united', 'national', 'local', 'express',
  'emergency', 'fast', 'affordable', 'reliable', 'trusted', 'family', 'brothers',
  'sons', 'tech', 'technology', 'digital', 'media', 'marketing', 'agency', 'design',
  'web', 'website', 'host', 'hosting', 'cloud', 'software', 'online', 'mail', 'email',
  'north', 'south', 'east', 'west', 'central', 'valley', 'coast', 'coastal', 'bay'
]);

const PARKED_MX_RX = /sedoparking|bodis\.com|parkingcrew|above\.com|parklogic|eftydns|afternic|hugedomains|dan\.com|undeveloped|localhost|0\.0\.0\.0|nullmx|nomail|suspended|parked/i;

const EMAIL_SYNTAX_RX = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

/**
 * Decodes Cloudflare Email Address Obfuscation (`data-cfemail="<hex>"`)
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
 * Normalizes escaped/glued candidate email strings (`u003einfo@shop.com`, `info@shop.comCall`).
 */
function sanitizeRawEmailCandidate(rawStr) {
  if (!rawStr || typeof rawStr !== 'string') return '';
  let s = rawStr
    .replace(/\\u003e|\\u003c|\\u0022|\\u0027|\\u0026|\\n|\\r|\\t/gi, ' ')
    .replace(/^u003e|^u0022|^%20|^3a/i, '')
    .replace(/&#64;/g, '@')
    .replace(/&#46;/g, '.')
    .trim();

  // Strip leading/trailing punctuation
  s = s.replace(/^[^a-zA-Z0-9]+/, '').replace(/[^a-zA-Z0-9]+$/, '');
  if (!s.includes('@')) return '';

  // Fix typo mailto links on contractor websites written as user@www.domain.com -> user@domain.com
  s = s.replace(/@www\./i, '@');

  // Fix common camelCase glued text right after standard TLDs in raw HTML (e.g. info@shop.comCall or office@hvac.netPhone)
  s = s.replace(/\.(com|net|org|us|biz|co|io|me)([A-Z][a-zA-Z0-9]*)$/, '.$1');
  // Fix digits glued after standard TLDs (e.g. info@shop.com207)
  s = s.replace(/\.(com|net|org|us|biz|co|io|me)(\d+)$/i, '.$1');

  return s.toLowerCase().trim();
}

function hasValidTld(email) {
  const parts = String(email || '').toLowerCase().split('.');
  if (parts.length < 2) return false;
  const tld = parts[parts.length - 1];
  return VALID_TLDS.has(tld);
}

function isSuspiciousLocalPart(localPart) {
  if (!localPart || localPart.length < 2 || localPart.length > 52) return true;
  if (TRAP_OR_SYSTEM_LOCAL_PARTS.has(localPart)) return true;
  // Pure digits (often phone numbers or IDs parsed as local@) or long hex hashes (Sentry/tracking tokens)
  if (/^\d{4,}$/.test(localPart)) return true;
  if (/^[0-9a-f]{16,}$/i.test(localPart)) return true;
  if (/^(noreply|no-reply|donotreply|postmaster|mailer-daemon|bounce|unsubscribe)/i.test(localPart)) return true;
  return false;
}

function isAgencyOrVendorDomain(emailDomain) {
  const d = String(emailDomain || '').toLowerCase();
  return AGENCY_AND_VENDOR_DOMAINS.some((v) => {
    const vl = v.toLowerCase();
    return d === vl || d.endsWith('.' + vl);
  });
}

function extractBrandStems(domainOrName) {
  const raw = String(domainOrName || '')
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\.[a-z]{2,12}$/, '');
  const tokens = raw.split(/[^a-z0-9]+/).filter(Boolean);
  const stems = new Set();

  for (const t of tokens) {
    if (t.length >= 4 && !GENERIC_TRADE_TOKENS.has(t)) {
      stems.add(t);
      if (t.length >= 7) stems.add(t.slice(0, 6));
    }
  }
  // Also strip common trade suffixes from concatenated domain stems (e.g. "stahlplumbingpittsburgh" -> "stahl")
  let stripped = raw.replace(/[^a-z0-9]/g, '');
  for (const g of ['plumbing', 'heating', 'cooling', 'hvac', 'electric', 'electrical', 'mechanical', 'services', 'service', 'repair', 'air', 'conditioning', 'roofing', 'appliance', 'garage', 'doors', 'door', 'inc', 'llc', 'co', 'company', 'and']) {
    stripped = stripped.replace(new RegExp(g, 'g'), ' ');
  }
  for (const part of stripped.split(/\s+/).filter(Boolean)) {
    if (part.length >= 4 && !GENERIC_TRADE_TOKENS.has(part)) {
      stems.add(part);
      if (part.length >= 6) stems.add(part.slice(0, 5));
    }
  }
  return [...stems];
}

/**
 * Verifies that an extracted email actually belongs to the target contractor
 * (exact domain, legitimate on-site SMB freemail, or verified sister brand domain — never a web agency).
 */
function verifyDomainOwnership(emailDomain, companyDomain, companyName = '', foundOnSite = true) {
  const eDom = String(emailDomain || '').toLowerCase().replace(/^www\./, '');
  const cDom = String(companyDomain || '').toLowerCase().replace(/^www\./, '');
  if (!eDom) return { ok: false, matchType: 'empty' };

  if (isAgencyOrVendorDomain(eDom)) {
    return { ok: false, matchType: 'third_party_vendor' };
  }

  if (cDom && (eDom === cDom || eDom.endsWith('.' + cDom) || cDom.endsWith('.' + eDom))) {
    return { ok: true, matchType: 'exact_domain' };
  }

  if (CONSUMER_FREEMAIL_DOMAINS.has(eDom)) {
    return foundOnSite
      ? { ok: true, matchType: 'onsite_freemail' }
      : { ok: false, matchType: 'unverified_freemail' };
  }

  // Sister domain check (e.g. website is stahlplumbingpittsburgh.com and on-site email is info@stahlplumbing.com)
  const companyStems = [
    ...extractBrandStems(cDom),
    ...extractBrandStems(companyName)
  ];
  const emailDomFlat = eDom.replace(/\.[a-z]{2,12}$/, '').replace(/[^a-z0-9]/g, '');
  for (const stem of companyStems) {
    if (stem.length >= 4 && emailDomFlat.includes(stem)) {
      return { ok: true, matchType: 'sister_brand_domain' };
    }
  }

  // If no companyDomain was provided (e.g. standalone CLI single-email check), allow non-vendor domain
  if (!cDom) {
    return { ok: true, matchType: 'standalone_domain' };
  }

  return { ok: false, matchType: 'unrelated_foreign_domain' };
}

/**
 * Extracts standard, mailto:, Cloudflare-encoded, and human-obfuscated
 * (`service [at] company [dot] com`) email candidates from contractor HTML.
 */
function extractCandidateEmails(rawHtml, cleanHtml, companyDomain = '', companyName = '') {
  const candidateMeta = new Map(); // email -> { fromMailto: boolean }
  const addCand = (rawCandidate, fromMailto = false) => {
    const clean = sanitizeRawEmailCandidate(rawCandidate);
    if (!clean) return;
    const prev = candidateMeta.get(clean);
    candidateMeta.set(clean, { fromMailto: Boolean(prev?.fromMailto || fromMailto) });
  };

  const raw = String(rawHtml || '');
  // Space-pad HTML tag boundaries so `<a>info@shop.com</a>Call` NEVER glues `Call` onto `.com`!
  const spacedClean = String(cleanHtml || '')
    .replace(/>/g, '> ')
    .replace(/</g, ' <')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#64;/g, '@')
    .replace(/&#46;/g, '.');

  // 1. mailto: links (highest confidence — explicitly clickable email link on contractor site)
  for (const m of raw.matchAll(/mailto:([^"'\s>?#&<]+)/gi)) {
    try {
      const decoded = decodeURIComponent(m[1]).trim();
      if (decoded.includes('@')) addCand(decoded, true);
    } catch { /* ignore */ }
  }

  // 2. Cloudflare data-cfemail attributes in normal 200 OK HTML
  for (const m of raw.matchAll(/data-cfemail=["']([0-9a-fA-F]{8,160})["']/g)) {
    const dec = decodeCfEmail(m[1]);
    if (dec && dec.includes('@')) addCand(dec, true);
  }

  // 3. Standard visible emails across space-padded visible text
  const visible = spacedClean.replace(/<[^>]+>/g, ' ');
  for (const m of visible.matchAll(/\b([a-zA-Z0-9._%+-]{2,52}@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,14})\b/g)) {
    addCand(m[1], false);
  }

  // 4. Text-obfuscated emails: "office [at] coolairhvac [dot] com" or "info (at) domain.com"
  const obfRx = /\b([a-zA-Z0-9._%+-]{2,40})\s*(?:\[at\]|\(at\)|\sat\s)\s*([a-zA-Z0-9.-]{2,50})\s*(?:(?:\[dot\]|\(dot\)|\sdot\s|\.)\s*([a-zA-Z]{2,10}))\b/gi;
  for (const m of visible.matchAll(obfRx)) {
    const rebuilt = `${m[1]}@${m[2]}.${m[3]}`.replace(/\s+/g, '');
    addCand(rebuilt, false);
  }

  const normDom = String(companyDomain || '').toLowerCase().replace(/^www\./, '');
  const filtered = [...candidateMeta.keys()].filter((email) => {
    if (!email || email.length > 80) return false;
    if (email.includes('..')) return false;
    if (!EMAIL_SYNTAX_RX.test(email)) return false;
    if (!hasValidTld(email)) return false;
    if (JUNK_OR_ASSET_SUBSTRINGS.some((j) => email.includes(j.toLowerCase()))) return false;
    const [local, dom] = email.split('@');
    if (isSuspiciousLocalPart(local)) return false;
    if (DISPOSABLE_DOMAINS.has(dom)) return false;
    const ownership = verifyDomainOwnership(dom, normDom, companyName, true);
    if (!ownership.ok) return false;
    return true;
  });

  // Sort priority:
  // 0: Personal/owner @companyDomain (Grade A)
  // 1: Role @companyDomain from mailto:/cfemail (Grade B+)
  // 2: Role @companyDomain from text (Grade B)
  // 3: Sister brand domain @brand (Grade A/B)
  // 4: Verified mailto: SMB freemail (Grade A freemail)
  // 5: Visible text SMB freemail
  filtered.sort((a, b) => {
    const rank = (e) => {
      const [loc, dom] = e.split('@');
      const isOwn = normDom && (dom === normDom || dom.endsWith('.' + normDom));
      const isRole = ROLE_LOCAL_PARTS.has(loc);
      const fromMailto = candidateMeta.get(e)?.fromMailto;
      if (isOwn && !isRole) return 0;
      if (isOwn && isRole && fromMailto) return 1;
      if (isOwn && isRole) return 2;
      if (!CONSUMER_FREEMAIL_DOMAINS.has(dom)) return isRole ? 3 : 2.5;
      return fromMailto ? 4 : 5;
    };
    return rank(a) - rank(b);
  });

  return filtered;
}

function fingerprintMailProvider(mxRecords) {
  if (!mxRecords || mxRecords.length === 0) return 'None';
  const top = mxRecords.map((r) => String(r.exchange || '').toLowerCase()).join(' ');
  if (/google\.com|googlemail\.com|aspmx\.l\.google/.test(top)) return 'Google Workspace';
  if (/protection\.outlook\.com|outlook\.com|office365|hotmail\.com/.test(top)) return 'Microsoft 365';
  if (/icloud\.com|me\.com|apple\.com/.test(top)) return 'Apple iCloud Mail';
  if (/zoho\.com|zohomail/.test(top)) return 'Zoho Mail';
  if (/secureserver\.net/.test(top)) return 'GoDaddy Email';
  if (/protonmail\.ch|proton\.me/.test(top)) return 'ProtonMail';
  if (/pphosted\.com/.test(top)) return 'Proofpoint';
  if (/mimecast\.com/.test(top)) return 'Mimecast';
  if (/barracudanetworks\.com|ess\.barracuda/.test(top)) return 'Barracuda';
  if (/mx\.cloudflare\.net/.test(top)) return 'Cloudflare Routing';
  if (/emailsrvr\.com/.test(top)) return 'Rackspace Email';
  if (/titan\.email/.test(top)) return 'Titan Mail';
  if (/privateemail\.com/.test(top)) return 'Namecheap PrivateEmail';
  if (/yahoodns\.net/.test(top)) return 'Yahoo Mail';
  if (/ionos\.com|1and1/.test(top)) return 'IONOS Mail';
  if (/fastmail\.com|messagingengine\.com/.test(top)) return 'Fastmail';
  if (/dreamhost\.com/.test(top)) return 'DreamHost Mail';
  if (/hostinger\.com/.test(top)) return 'Hostinger Mail';
  if (/websitewelcome\.com|unifiedlayer\.com|bluehost\.com/.test(top)) return 'Bluehost/cPanel Mail';
  if (/siteground|sgvps\.net|mailspamprotection\.com/.test(top)) return 'SiteGround Mail';
  if (/inmotionhosting\.com/.test(top)) return 'InMotion Mail';
  if (/netsolmail\.net|networksolutions|register\.com/.test(top)) return 'Network Solutions Mail';
  if (/comcast\.net/.test(top)) return 'Comcast Mail';
  if (/att\.net|prodigy\.net/.test(top)) return 'AT&T Mail';
  return 'Custom Business MX';
}

async function resolveWithFallback(fnName, target) {
  try {
    return await publicDns[fnName](target);
  } catch {
    try {
      return await dns[fnName](target);
    } catch {
      return null;
    }
  }
}

async function verifyMxHostResolves(mxExchange) {
  const host = String(mxExchange || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host || PARKED_MX_RX.test(host)) return false;
  if (mxHostIpCache.has(host)) return mxHostIpCache.get(host);

  const v4 = await resolveWithFallback('resolve4', host);
  let ok = Array.isArray(v4) && v4.length > 0 && !v4.includes('0.0.0.0') && !v4.includes('127.0.0.1');
  if (!ok) {
    const v6 = await resolveWithFallback('resolve6', host);
    ok = Array.isArray(v6) && v6.length > 0;
  }
  mxHostIpCache.set(host, ok);
  return ok;
}

async function inspectDomainMailHealth(domain) {
  const cleanDom = String(domain || '').trim().toLowerCase().replace(/^www\./, '');
  if (!cleanDom) {
    return {
      hasMx: false,
      mxHostResolves: false,
      isParkedMx: false,
      spfRejectsAllMail: false,
      hasA: false,
      hasSpf: false,
      hasDmarc: false,
      provider: 'None',
      primaryMx: ''
    };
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
    ? mxRaw
        .filter((r) => r && r.exchange && r.exchange !== '.' && r.exchange !== '0.0.0.0')
        .sort((a, b) => a.priority - b.priority)
    : [];

  const allExchanges = mxRecords.map((r) => String(r.exchange || '').toLowerCase()).join(' ');
  const isParkedMx = mxRecords.length > 0 && PARKED_MX_RX.test(allExchanges);
  const primaryMx = mxRecords.length > 0 ? String(mxRecords[0].exchange).replace(/\.$/, '') : '';
  const mxHostResolves = primaryMx && !isParkedMx ? await verifyMxHostResolves(primaryMx) : false;
  const hasMx = mxRecords.length > 0 && !isParkedMx && mxHostResolves;

  let hasA = false;
  if (!hasMx) {
    const aRaw = await resolveWithFallback('resolve4', cleanDom);
    hasA = Array.isArray(aRaw) && aRaw.length > 0;
  }

  const flatTxt = Array.isArray(txtRaw) ? txtRaw.map((chunks) => chunks.join('')).join('\n') : '';
  const flatDmarc = Array.isArray(dmarcRaw) ? dmarcRaw.map((chunks) => chunks.join('')).join('\n') : '';

  // Detect explicit dead-mail SPF record: `v=spf1 -all` (explicitly declares domain sends zero mail)
  const spfLines = flatTxt.split('\n').map((l) => l.trim()).filter((l) => /^v=spf1\b/i.test(l));
  const spfRejectsAllMail = spfLines.some((l) => /^v=spf1\s+-all$/i.test(l));
  const hasSpf = spfLines.length > 0 && !spfRejectsAllMail;
  const hasDmarc = /v=DMARC1/i.test(flatDmarc);
  const provider = hasMx ? fingerprintMailProvider(mxRecords) : (isParkedMx ? 'Parked/Dead MX' : 'None');

  const info = {
    hasMx,
    mxHostResolves,
    isParkedMx,
    spfRejectsAllMail,
    hasA,
    hasSpf,
    hasDmarc,
    provider,
    primaryMx
  };
  domainDnsCache.set(cleanDom, info);
  return info;
}

/**
 * Optional non-intrusive SMTP RCPT check (3.5s timeout).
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
 * Full multi-layer anti-bounce email validation & scoring (0–100).
 * @param {string} rawEmail
 * @param {object} opts { companyDomain, companyName, foundOnSite, smtpProbe }
 */
async function validateEmail(rawEmail, opts = {}) {
  const email = sanitizeRawEmailCandidate(String(rawEmail || '').replace(/^mailto:/i, '').split('?')[0]);
  const companyDomain = String(opts.companyDomain || '').trim().toLowerCase().replace(/^www\./, '');
  const companyName = String(opts.companyName || '').trim();
  const foundOnSite = opts.foundOnSite !== false;
  const enableSmtp = Boolean(opts.smtpProbe || String(process.env.ENABLE_SMTP_PROBE || '').toLowerCase() === 'true');

  const fail = (tier, statusLabel, reason, extra = {}) => ({
    email: extra.keepEmail ? email : '',
    testedEmail: email,
    valid: false,
    deliverable: false,
    bounceSafe: false,
    bounceSafetyLabel: 'HOLD (Do Not Cold Email)',
    score: extra.score || 0,
    tier,
    statusLabel,
    mxActive: extra.mxActive || 'No',
    provider: extra.provider || 'None',
    spfActive: extra.spfActive || 'No',
    reason
  });

  if (!email) {
    return fail('Web Form Only', 'Web Form / Phone Only (No Email Published)', 'empty');
  }

  if (!EMAIL_SYNTAX_RX.test(email) || email.includes('..') || email.length > 80 || !hasValidTld(email)) {
    return fail('Invalid', 'Rejected (Invalid Syntax or TLD)', 'invalid_syntax_or_tld');
  }

  if (JUNK_OR_ASSET_SUBSTRINGS.some((j) => email.includes(j.toLowerCase()))) {
    return fail('Invalid', 'Rejected (Template/Asset Address)', 'junk_template_domain');
  }

  const [localPart, emailDomain] = email.split('@');

  if (DISPOSABLE_DOMAINS.has(emailDomain)) {
    return fail('Invalid', 'Rejected (Disposable Domain)', 'disposable_domain', { provider: 'Disposable' });
  }

  if (isSuspiciousLocalPart(localPart)) {
    return fail('Invalid', 'Rejected (No-Reply / System Trap)', 'system_noreply_trap', { score: 10 });
  }

  const ownership = verifyDomainOwnership(emailDomain, companyDomain, companyName, foundOnSite);
  if (!ownership.ok) {
    return fail('Invalid', `Rejected (Third-Party / Unrelated Domain: ${ownership.matchType})`, ownership.matchType);
  }

  const dnsHealth = await inspectDomainMailHealth(emailDomain);
  if (!dnsHealth.hasMx) {
    const why = dnsHealth.isParkedMx
      ? 'Rejected (Parked Domain MX)'
      : 'Rejected (No Active/Resolvable MX Server)';
    return fail('Invalid', why, dnsHealth.isParkedMx ? 'parked_mx' : 'no_mx_record', {
      score: dnsHealth.hasA ? 15 : 0,
      spfActive: dnsHealth.hasSpf ? 'Yes' : 'No'
    });
  }

  let smtpResult = { status: 'not_requested' };
  if (enableSmtp && dnsHealth.primaryMx) {
    smtpResult = await probeSmtpRecipient(dnsHealth.primaryMx, email);
    if (smtpResult.status === 'smtp_rejected') {
      return fail('Invalid', 'Rejected (SMTP 550 Mailbox Missing)', 'smtp_550_rejected', {
        score: 10,
        mxActive: 'Yes',
        provider: dnsHealth.provider,
        spfActive: dnsHealth.hasSpf ? 'Yes' : 'No'
      });
    }
  }

  // CRITICAL ANTI-BOUNCE GUARD:
  // Without SMTP 250 acceptance, unverified guesses (`foundOnSite === false`, e.g. invented `info@domain.com`)
  // cause 15-35% hard bounces on Google Workspace & Microsoft 365. Never mark guesses bounce-safe!
  if (!foundOnSite && smtpResult.status !== 'smtp_accepted') {
    return {
      email,
      valid: true,
      deliverable: false,
      bounceSafe: false,
      bounceSafetyLabel: 'HOLD (Unverified Guess — Web Form Only)',
      score: 52,
      tier: 'Grade C (Hold)',
      statusLabel: `Unverified Guess — Hold Cold Email (${dnsHealth.provider})`,
      mxActive: 'Yes',
      provider: dnsHealth.provider,
      primaryMx: dnsHealth.primaryMx,
      spfActive: dnsHealth.hasSpf ? 'Yes' : 'No',
      dmarcActive: dnsHealth.hasDmarc ? 'Yes' : 'No',
      isRole: ROLE_LOCAL_PARTS.has(localPart),
      foundOnSite: false,
      domainMatch: ownership.matchType,
      smtpStatus: smtpResult.status,
      reason: 'unverified_role_guess_held'
    };
  }

  const isRole = ROLE_LOCAL_PARTS.has(localPart);
  const isFreemail = CONSUMER_FREEMAIL_DOMAINS.has(emailDomain);
  const matchesExact = ownership.matchType === 'exact_domain' || ownership.matchType === 'sister_brand_domain';

  let score = 74; // Verbatim published email + live, IP-resolved, non-parked MX server
  if (matchesExact) score += 10;
  if (!isRole && !isFreemail) score += 8;
  if (isFreemail && foundOnSite) score += 6;
  if (dnsHealth.hasSpf) score += 4;
  if (dnsHealth.hasDmarc) score += 3;
  if (dnsHealth.spfRejectsAllMail && !isFreemail) score -= 18;
  if (smtpResult.status === 'smtp_accepted') score += 4;

  score = Math.max(0, Math.min(99, score));
  const bounceSafe = score >= 75;

  let tier = 'Grade B';
  let statusLabel = `Verified Published Role (${dnsHealth.provider})`;
  if (!isRole) {
    tier = 'Grade A';
    statusLabel = isFreemail
      ? `Verified On-Site Owner Inbox (${dnsHealth.provider})`
      : `Verified Direct Inbox (${dnsHealth.provider})`;
  }

  return {
    email,
    valid: true,
    deliverable: bounceSafe,
    bounceSafe,
    bounceSafetyLabel: bounceSafe ? 'OK_TO_SEND (Bounce-Safe)' : 'HOLD (Low Mail Trust)',
    score,
    tier,
    statusLabel,
    mxActive: 'Yes',
    provider: dnsHealth.provider,
    primaryMx: dnsHealth.primaryMx,
    spfActive: dnsHealth.hasSpf ? 'Yes' : 'No',
    dmarcActive: dnsHealth.hasDmarc ? 'Yes' : 'No',
    isRole,
    foundOnSite: true,
    domainMatch: ownership.matchType,
    smtpStatus: smtpResult.status,
    reason: 'ok'
  };
}

/**
 * Picks the highest-scoring bounce-safe email from verbatim published candidates.
 * Does NOT fabricate `info@domain.com` guesses so bounce rates remain < 1.5%.
 */
async function selectAndValidateBestEmail(candidates, companyDomain, opts = {}) {
  let best = null;
  for (const cand of candidates) {
    const res = await validateEmail(cand, {
      companyDomain,
      companyName: opts.companyName || '',
      foundOnSite: true,
      smtpProbe: opts.smtpProbe
    });
    if (res.bounceSafe) {
      if (!best || res.score > best.score || (res.tier === 'Grade A' && best.tier !== 'Grade A')) {
        best = res;
      }
      // Fast-path: Grade A exact domain >= 90 is unbeatable
      if (best.tier === 'Grade A' && best.domainMatch === 'exact_domain' && best.score >= 90) {
        return best;
      }
    }
  }
  if (best) return best;

  const cleanDom = String(companyDomain || '').trim().toLowerCase().replace(/^www\./, '');
  const domHealth = cleanDom ? await inspectDomainMailHealth(cleanDom) : { hasMx: false, provider: 'None', hasSpf: false };

  return {
    email: '',
    valid: false,
    deliverable: false,
    bounceSafe: false,
    bounceSafetyLabel: 'HOLD (Web Form / Phone Only)',
    score: 0,
    tier: 'Web Form Only',
    statusLabel: domHealth.hasMx
      ? `Web Form Only — MX Active (${domHealth.provider})`
      : 'Web Form / Phone Only (No MX)',
    mxActive: domHealth.hasMx ? 'Yes' : 'No',
    provider: domHealth.provider || 'None',
    spfActive: domHealth.hasSpf ? 'Yes' : 'No',
    reason: 'no_published_email_found'
  };
}

// Standalone CLI runner:
//   node src/emailValidator.js --email service@austinplumbing.com
//   node src/emailValidator.js   (validates entire output/us_field_service_leads.json vault)
async function runCli() {
  const args = process.argv.slice(2);
  const emailIdx = args.indexOf('--email');
  const singleEmail = emailIdx !== -1 && args[emailIdx + 1] ? args[emailIdx + 1].trim() : '';
  const smtpProbe = args.includes('--smtp-probe');

  if (singleEmail) {
    const dom = singleEmail.split('@')[1] || '';
    const res = await validateEmail(singleEmail, { companyDomain: dom, foundOnSite: true, smtpProbe });
    console.log('=== FieldZenPro Multi-Layer Anti-Bounce Email Validator ===');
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
  console.log(`=== Anti-Bounce Validation on ${leads.length} US FSM Leads (Syntax + TLD + Ownership + MX IP Resolution + SPF/DMARC) ===`);

  let bounceSafeCount = 0;
  let gradeACount = 0;
  let gradeBCount = 0;
  let heldOrWebFormCount = 0;
  const details = new Array(leads.length);
  let cursorIdx = 0;
  const seenEmails = new Set();

  async function worker() {
    while (cursorIdx < leads.length) {
      const idx = cursorIdx++;
      const lead = leads[idx];
      let dom = '';
      try { dom = new URL(lead.website).hostname.replace(/^www\./i, ''); } catch { /* ignore */ }
      const wasGuessedPattern = /Pattern|Unverified Guess|Web Form|Duplicate Shared/i.test(lead.emailStatus || '');
      const foundOnSite = Boolean(lead.email) && !wasGuessedPattern;

      const v = lead.email
        ? await validateEmail(lead.email, {
            companyDomain: dom,
            companyName: lead.companyName || '',
            foundOnSite,
            smtpProbe
          })
        : await selectAndValidateBestEmail([], dom, { companyName: lead.companyName || '' });

      let finalBounceSafe = Boolean(v.bounceSafe);
      if (finalBounceSafe && v.email) {
        const em = v.email.toLowerCase();
        if (seenEmails.has(em)) {
          finalBounceSafe = false;
          v.statusLabel = 'Shared Multi-Branch Inbox (Held — Duplicate Prevented)';
          v.bounceSafetyLabel = 'HOLD (Duplicate Shared Inbox)';
        } else {
          seenEmails.add(em);
        }
      }

      lead.email = finalBounceSafe ? v.email : '';
      lead.emailStatus = v.statusLabel;
      lead.mxActive = v.mxActive;
      lead.emailScore = finalBounceSafe ? v.score : 0;
      lead.emailTier = finalBounceSafe ? v.tier : 'Web Form Only';
      lead.mailProvider = v.provider;
      lead.spfActive = v.spfActive;
      lead.bounceSafe = finalBounceSafe;
      lead.bounceSafetyLabel = finalBounceSafe ? 'OK_TO_SEND (Bounce-Safe)' : v.bounceSafetyLabel;

      if (finalBounceSafe) {
        bounceSafeCount++;
        if (v.tier === 'Grade A') gradeACount++;
        else gradeBCount++;
      } else {
        heldOrWebFormCount++;
      }
      details[idx] = {
        companyName: lead.companyName,
        website: lead.website,
        email: lead.email,
        bounceSafe: finalBounceSafe,
        tier: lead.emailTier,
        score: lead.emailScore,
        provider: v.provider,
        mxActive: v.mxActive,
        spfActive: v.spfActive
      };
    }
  }

  await Promise.all(Array.from({ length: Math.min(45, Math.max(1, leads.length)) }, () => worker()));

  fs.writeFileSync(jsonPath, JSON.stringify(leads), 'utf8');
  const summary = {
    validatedAt: new Date().toISOString(),
    totalLeads: leads.length,
    bounceSafeReadyToSend: bounceSafeCount,
    gradeADirectInbox: gradeACount,
    gradeBPublishedRoleInbox: gradeBCount,
    heldWebFormOrPhoneOnly: heldOrWebFormCount,
    sampleDetails: details.slice(0, 500)
  };
  fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2), 'utf8');

  console.log(`Anti-Bounce Validation Complete -> Bounce-Safe Ready for Cold Email: ${bounceSafeCount}/${leads.length} (Grade A Direct: ${gradeACount}, Grade B Published Role: ${gradeBCount}, Held Web-Form/Phone-Only: ${heldOrWebFormCount})`);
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
  sanitizeRawEmailCandidate,
  verifyDomainOwnership,
  extractCandidateEmails,
  inspectDomainMailHealth,
  validateEmail,
  selectAndValidateBestEmail
};
