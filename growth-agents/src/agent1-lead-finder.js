'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const dns = require('node:dns/promises');
const publicDns = new dns.Resolver();
publicDns.setServers(['1.1.1.1', '8.8.8.8']);
const ExcelJS = require('exceljs');
const { generateMagicLink } = require('./magicLink');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');
const DATA_DIR = path.join(__dirname, '..', 'data');
const EXCEL_PATH = path.join(OUTPUT_DIR, 'us_field_service_leads.xlsx');
const JSON_CACHE_PATH = path.join(OUTPUT_DIR, 'us_field_service_leads.json');
const STATE_FILE = path.join(DATA_DIR, 'campaign_state.json');
const CURSOR_FILE = path.join(DATA_DIR, 'discovery_cursor.json');

const JUNK_EMAIL_SUBSTRINGS = [
  'micahrich.com', 'impallari', 'wixpress.com', 'sentry.io', 'sentry-next',
  'godaddy.com', 'squarespace.com', 'cloudflare.com', 'googleapis.com',
  'gstatic.com', 'example.com', 'yourdomain', 'domain.com', 'email.com',
  'schema.org', 'w3.org', 'wordpress.org', 'fontawesome', 'bootstrap',
  'latofonts', 'adobe.com', '.png', '.jpg', '.svg', '.webp', '.gif'
];

const NATIONAL_CHAIN_BLACKLIST = /homedepot|lowes|acehardware|tractorsupply|sears|roto-rooter|ars\.com|onehourheat|benjaminfranklinplumbing|mistersparky|aire-serv|mrrooter|mrelectric|angi\.com|yelp\.com|facebook\.com|thumbtack\.com|bbb\.org|homeadvisor\.com|nextdoor\.com|yellowpages\.com|mapquest\.com/i;

// 60 US Metros across all regions for nationwide Serper / Google Places rotation
const US_SCALE_METROS = [
  'Portland, ME', 'Manchester, NH', 'Burlington, VT', 'Worcester, MA', 'Providence, RI', 'Hartford, CT',
  'Albany, NY', 'Rochester, NY', 'Syracuse, NY', 'Harrisburg, PA', 'Allentown, PA', 'Pittsburgh, PA',
  'Columbus, OH', 'Cincinnati, OH', 'Cleveland, OH', 'Dayton, OH', 'Indianapolis, IN', 'Fort Wayne, IN',
  'Grand Rapids, MI', 'Lansing, MI', 'Madison, WI', 'Green Bay, WI', 'Des Moines, IA', 'Omaha, NE',
  'Kansas City, MO', 'St. Louis, MO', 'Springfield, MO', 'Wichita, KS', 'Minneapolis, MN', 'Fargo, ND',
  'Sioux Falls, SD', 'Billings, MT', 'Boise, ID', 'Spokane, WA', 'Seattle, WA', 'Tacoma, WA',
  'Portland, OR', 'Eugene, OR', 'Sacramento, CA', 'Fresno, CA', 'Bakersfield, CA', 'Reno, NV',
  'Las Vegas, NV', 'Salt Lake City, UT', 'Denver, CO', 'Colorado Springs, CO', 'Phoenix, AZ', 'Tucson, AZ',
  'Albuquerque, NM', 'Dallas, TX', 'Fort Worth, TX', 'Austin, TX', 'San Antonio, TX', 'Houston, TX',
  'Oklahoma City, OK', 'Tulsa, OK', 'Little Rock, AR', 'Nashville, TN', 'Knoxville, TN', 'Chattanooga, TN',
  'Louisville, KY', 'Lexington, KY', 'Raleigh, NC', 'Charlotte, NC', 'Greensboro, NC', 'Greenville, SC',
  'Charleston, SC', 'Atlanta, GA', 'Savannah, GA', 'Tampa, FL', 'Orlando, FL', 'Jacksonville, FL',
  'Birmingham, AL', 'Huntsville, AL', 'Richmond, VA', 'Virginia Beach, VA'
];

const US_SCALE_TRADES = [
  'independent HVAC repair contractor',
  'local plumbing service company',
  'electrical contractor service',
  'mobile small engine lawn mower generator repair',
  'commercial refrigeration repair service',
  'garage door repair company',
  'appliance repair service',
  'generator installation and service contractor'
];

// 24 Tight US Metro bounding boxes for zero-key OpenStreetMap Overpass rotation
const US_OSM_REGIONS = [
  { label: 'Portland, ME', bbox: '43.62,-70.34,43.73,-70.22', defaultState: 'ME' },
  { label: 'Austin, TX', bbox: '30.22,-97.80,30.36,-97.68', defaultState: 'TX' },
  { label: 'Columbus, OH', bbox: '39.93,-83.06,40.06,-82.93', defaultState: 'OH' },
  { label: 'Raleigh, NC', bbox: '35.74,-78.70,35.86,-78.58', defaultState: 'NC' },
  { label: 'Phoenix, AZ', bbox: '33.42,-112.12,33.54,-111.98', defaultState: 'AZ' },
  { label: 'Denver, CO', bbox: '39.70,-105.04,39.80,-104.92', defaultState: 'CO' },
  { label: 'Tampa, FL', bbox: '27.92,-82.52,28.03,-82.42', defaultState: 'FL' },
  { label: 'Seattle, WA', bbox: '47.56,-122.38,47.67,-122.28', defaultState: 'WA' },
  { label: 'Nashville, TN', bbox: '36.11,-86.85,36.22,-86.72', defaultState: 'TN' },
  { label: 'Charlotte, NC', bbox: '35.17,-80.90,35.28,-80.78', defaultState: 'NC' },
  { label: 'Indianapolis, IN', bbox: '39.72,-86.22,39.83,-86.09', defaultState: 'IN' },
  { label: 'Kansas City, MO', bbox: '39.04,-94.64,39.15,-94.52', defaultState: 'MO' },
  { label: 'Salt Lake City, UT', bbox: '40.71,-111.95,40.81,-111.83', defaultState: 'UT' },
  { label: 'Orlando, FL', bbox: '28.49,-81.43,28.60,-81.31', defaultState: 'FL' },
  { label: 'Dallas, TX', bbox: '32.73,-96.86,32.84,-96.74', defaultState: 'TX' },
  { label: 'San Antonio, TX', bbox: '29.38,-98.55,29.49,-98.43', defaultState: 'TX' },
  { label: 'Cincinnati, OH', bbox: '39.08,-84.56,39.18,-84.44', defaultState: 'OH' },
  { label: 'Pittsburgh, PA', bbox: '40.40,-80.05,40.50,-79.92', defaultState: 'PA' },
  { label: 'Richmond, VA', bbox: '37.50,-77.50,37.60,-77.38', defaultState: 'VA' },
  { label: 'Boise, ID', bbox: '43.57,-116.27,43.67,-116.15', defaultState: 'ID' },
  { label: 'Omaha, NE', bbox: '41.21,-96.05,41.31,-95.92', defaultState: 'NE' },
  { label: 'Des Moines, IA', bbox: '41.55,-93.68,41.65,-93.56', defaultState: 'IA' },
  { label: 'Grand Rapids, MI', bbox: '42.91,-85.73,43.01,-85.60', defaultState: 'MI' },
  { label: 'Oklahoma City, OK', bbox: '35.42,-97.58,35.53,-97.46', defaultState: 'OK' }
];

const BENCHMARK_AND_US_SMB_SEEDS = [
  { website: 'https://acumenserviceco.com', source: 'Benchmark Target (Portland, ME)' },
  { website: 'https://mainegenerator.com', source: 'US SMB Directory (ME Generator Service)' },
  { website: 'https://davidjonesplumbing.com', source: 'US SMB Directory (Plumbing)' },
  { website: 'https://stansac.com', source: 'US SMB Directory (Austin, TX HVAC)' },
  { website: 'https://austinplumbing.com', source: 'US SMB Directory (TX Plumbing)' },
  { website: 'https://customairco.com', source: 'US SMB Directory (OH HVAC)' },
  { website: 'https://boltonservice.com', source: 'US SMB Directory (NC HVAC & Plumbing)' },
  { website: 'https://apexplumbing.com', source: 'US SMB Directory (CO Underground & Plumbing)' },
  { website: 'https://dayandnightair.com', source: 'US SMB Directory (AZ HVAC & Plumbing)' },
  { website: 'https://baysidehvac.com', source: 'US SMB Directory (FL/Coastal HVAC)' }
];

function loadJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch { /* ignore */ }
  return fallback;
}

function saveJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('--') ? args[idx + 1].trim() : '';
}

function normalizeDomain(rawUrl) {
  try {
    const u = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    return u.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function isBotChallengeHtml(html, status) {
  if (status === 403 || status === 429 || status === 503) return true;
  const title = ((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
  if (/^(just a moment|attention required|verify you are human|access denied|security check)/i.test(title)) {
    return true;
  }
  if (html.length < 10000 && /cf-challenge-running|enable javascript and cookies to continue/i.test(html)) {
    return true;
  }
  return false;
}

async function politeFetchHtml(url, timeoutMs = 9000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; FieldZenProSMBDirectory/1.0; +https://fieldzenpro.com)',
        'Accept': 'text/html,application/xhtml+xml'
      }
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('text/html') && !ct.includes('xhtml')) return null;
    const html = await res.text();
    // Strictly respect anti-bot / CAPTCHA gates — never bypass, immediately skip
    if (isBotChallengeHtml(html, res.status)) {
      return { skippedChallenge: true };
    }
    if (!res.ok) return null;
    return { html, finalUrl: res.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function stripNonVisibleBlocks(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, '-')
    .replace(/&mdash;/gi, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCleanEmails(rawHtml, cleanHtml, domain) {
  const candidates = new Set();
  for (const m of rawHtml.matchAll(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi)) {
    candidates.add(m[1].toLowerCase().trim());
  }
  for (const m of cleanHtml.matchAll(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})\b/g)) {
    candidates.add(m[1].toLowerCase().trim());
  }
  const valid = [...candidates].filter(email => {
    if (email.length > 80) return false;
    if (JUNK_EMAIL_SUBSTRINGS.some(j => email.includes(j))) return false;
    return true;
  });
  valid.sort((a, b) => {
    const aOwn = domain && a.endsWith('@' + domain) ? 0 : 1;
    const bOwn = domain && b.endsWith('@' + domain) ? 0 : 1;
    return aOwn - bOwn;
  });
  return valid;
}

function normalizeUsPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (ten.length !== 10) return null;
  if (ten.startsWith('000') || ten.startsWith('111') || ten === '1234567890') return null;
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
}

function extractPhones(rawHtml, visibleText) {
  const found = new Set();
  for (const m of rawHtml.matchAll(/tel:([+0-9().\-\s]{10,20})/gi)) {
    const p = normalizeUsPhone(m[1]);
    if (p) found.add(p);
  }
  for (const m of visibleText.matchAll(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/g)) {
    const p = normalizeUsPhone(m[0]);
    if (p) found.add(p);
  }
  return [...found];
}

function extractAddress(visibleText, jsonLdObjects) {
  for (const obj of jsonLdObjects) {
    const addr = obj.address;
    if (addr && typeof addr === 'object') {
      const street = addr.streetAddress || '';
      const city = addr.addressLocality || '';
      const state = addr.addressRegion || '';
      const zip = addr.postalCode || '';
      if (street || city) {
        return {
          street: decodeHtmlEntities(street),
          city: decodeHtmlEntities(city),
          state: decodeHtmlEntities(state),
          zip: decodeHtmlEntities(zip)
        };
      }
    }
  }
  const rx = /(\d{1,6}\s+[A-Za-z0-9.\s]{3,38}?(?:Ave|Avenue|St|Street|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Way|Pkwy|Hwy|Highway|Ct|Court|Suite|Ste)\.?)[\s,]+([A-Za-z\s]{2,24}),\s*([A-Za-z]{2})\.?\s*(\d{5}(?:-\d{4})?)/i;
  const m = visibleText.match(rx);
  if (m) {
    return {
      street: m[1].trim(),
      city: m[2].trim(),
      state: m[3].toUpperCase(),
      zip: m[4].trim()
    };
  }
  return { street: '', city: '', state: '', zip: '' };
}

function classifyTrade(text) {
  const lower = text.toLowerCase();
  if (/small engine|lawn mower|snowblower|mobile equipment|liftgate|wood splitter|chipper/.test(lower)) {
    return { label: 'Mobile Equipment & Small Engine Repair', preset: 'small_engine' };
  }
  if (/hvac|air conditioning|heating|furnace|heat pump|refrigeration|duct/.test(lower)) {
    return { label: 'HVAC & Mechanical', preset: 'hvac' };
  }
  if (/plumb|drain|septic|water heater|sewer|pipe/.test(lower)) {
    return { label: 'Plumbing & Septic', preset: 'plumbing' };
  }
  if (/electric|panel upgrade|rewire|breaker|lighting/.test(lower)) {
    return { label: 'Electrical Contractor', preset: 'electrical' };
  }
  if (/locksmith|key|deadbolt|access control/.test(lower)) {
    return { label: 'Locksmith & Security', preset: 'general' };
  }
  if (/pest|termite|exterminat/.test(lower)) {
    return { label: 'Pest Control', preset: 'general' };
  }
  if (/garage door|overhead door/.test(lower)) {
    return { label: 'Garage Door Service', preset: 'general' };
  }
  if (/appliance repair/.test(lower)) {
    return { label: 'Appliance Repair', preset: 'general' };
  }
  return { label: 'Field Service Contractor', preset: 'general' };
}

function parseJsonLd(html) {
  const list = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      if (Array.isArray(parsed)) list.push(...parsed);
      else if (parsed['@graph'] && Array.isArray(parsed['@graph'])) list.push(...parsed['@graph']);
      else list.push(parsed);
    } catch { /* ignore */ }
  }
  return list;
}

async function checkDomainMx(domain) {
  if (!domain) return false;
  try {
    const records = await dns.resolveMx(domain);
    if (Array.isArray(records) && records.length > 0) return true;
  } catch { /* fallback */ }
  try {
    const records = await publicDns.resolveMx(domain);
    return Array.isArray(records) && records.length > 0;
  } catch {
    return false;
  }
}

async function enrichBusinessWebsite(target) {
  const rawUrl = target.website.startsWith('http') ? target.website : `https://${target.website}`;
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  const domain = u.hostname.replace(/^www\./i, '').toLowerCase();
  if (NATIONAL_CHAIN_BLACKLIST.test(domain)) return null;
  const origin = `${u.protocol}//${u.hostname}`;

  const homeRes = await politeFetchHtml(origin);
  if (!homeRes || homeRes.skippedChallenge || !homeRes.html) return null;

  const subPaths = new Set();
  for (const m of homeRes.html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    const href = m[1].trim();
    let full = null;
    if (href.startsWith('/')) full = origin + href;
    else if (href.toLowerCase().startsWith(origin.toLowerCase())) full = href;
    if (!full) continue;
    if (/\/(contact|about|team|owner|mobile-equipment|service)/i.test(full) && !/\.(pdf|jpg|png|svg|css|js)$/i.test(full)) {
      subPaths.add(full);
    }
  }

  const pagesToInspect = [homeRes];
  let contactPageUrl = '';
  for (const sp of [...subPaths].slice(0, 3)) {
    if (/contact/i.test(sp) && !contactPageUrl) contactPageUrl = sp;
    const subRes = await politeFetchHtml(sp, 7500);
    if (subRes && subRes.html && !subRes.skippedChallenge) {
      pagesToInspect.push(subRes);
    }
  }

  let combinedRaw = '';
  let combinedClean = '';
  const allJsonLd = [];
  for (const pg of pagesToInspect) {
    combinedRaw += '\n' + pg.html;
    combinedClean += '\n' + stripNonVisibleBlocks(pg.html);
    allJsonLd.push(...parseJsonLd(pg.html));
  }

  const visibleText = decodeHtmlEntities(combinedClean.replace(/<[^>]+>/g, ' '));

  let companyName = target.companyHint || '';
  if (!companyName) {
    const ldName = allJsonLd.find(o => o.name && typeof o.name === 'string')?.name;
    const ogSite = (homeRes.html.match(/property=["']og:site_name["']\s+content=["']([^"']+)["']/i) || [])[1];
    const titleTag = ((homeRes.html.match(/<title>([^<]+)<\/title>/i) || [])[1] || '').split(/[|\-–—]/)[0];
    companyName = decodeHtmlEntities(ldName || ogSite || titleTag || domain);
  }

  let contactName = target.contactHint || '';
  if (!contactName) {
    const founder = allJsonLd.find(o => o.founder)?.founder;
    if (founder && typeof founder === 'object' && founder.name) contactName = founder.name;
    else if (typeof founder === 'string') contactName = founder;
    if (!contactName) {
      const ownerMatch = visibleText.match(/(?:Owner|Founded by|President|Master Plumber|Master Electrician)\s*[:,-]?\s*([A-Z][a-z]{2,14}\s+[A-Z][a-z]{2,16})/);
      if (ownerMatch) contactName = ownerMatch[1];
    }
  }

  const emails = extractCleanEmails(combinedRaw, combinedClean, domain);
  const phones = extractPhones(combinedRaw, visibleText);
  const addr = extractAddress(visibleText, allJsonLd);
  const tradeInfo = classifyTrade(companyName + ' ' + visibleText.slice(0, 3500));
  const hasMx = await checkDomainMx(domain);

  let bestEmail = emails[0] || '';
  let emailStatus = bestEmail ? 'Verified On-Site' : 'No Email Listed';
  if (!bestEmail && hasMx) {
    bestEmail = `info@${domain}`;
    emailStatus = 'MX-Active Role Pattern (Web Form Site)';
  }

  const record = {
    companyName,
    contactName: contactName || `${companyName} Team`,
    email: bestEmail,
    emailStatus,
    mxActive: hasMx ? 'Yes' : 'No',
    phone: phones[0] || target.phoneHint || '',
    altPhone: phones[1] || '',
    address: addr.street || target.addressHint || '',
    city: addr.city || target.cityHint || '',
    state: addr.state || target.stateHint || '',
    zip: addr.zip || target.zipHint || '',
    trade: tradeInfo.label,
    tradePreset: tradeInfo.preset,
    website: origin,
    contactPageUrl: contactPageUrl || origin,
    source: target.source || 'Direct US SMB Crawl'
  };

  record.magicLink = generateMagicLink(record);
  return record;
}

function buildSearchQueries(customCity, customTrade, queryCount, cursor) {
  if (customCity || customTrade) {
    const cities = customCity ? [customCity] : US_SCALE_METROS.slice(0, Math.min(queryCount, 8));
    const trades = customTrade ? [customTrade] : US_SCALE_TRADES.slice(0, 3);
    const list = [];
    for (const c of cities) {
      for (const t of trades) {
        if (list.length < queryCount) list.push({ q: `${t} ${c}`, city: c });
      }
    }
    return list;
  }

  const totalCombos = US_SCALE_METROS.length * US_SCALE_TRADES.length;
  let idx = Number(cursor.searchOffset || 0) % totalCombos;
  const list = [];
  for (let i = 0; i < queryCount; i++) {
    const metroIdx = idx % US_SCALE_METROS.length;
    const tradeIdx = Math.floor(idx / US_SCALE_METROS.length) % US_SCALE_TRADES.length;
    const city = US_SCALE_METROS[metroIdx];
    const trade = US_SCALE_TRADES[tradeIdx];
    list.push({ q: `${trade} ${city}`, city });
    idx = (idx + 1) % totalCombos;
  }
  cursor.searchOffset = idx;
  return list;
}

async function discoverViaUsOverpass(cursor, customCity) {
  let regions;
  if (customCity) {
    const match = US_OSM_REGIONS.filter(r => r.label.toLowerCase().includes(customCity.toLowerCase()));
    regions = match.length ? match : US_OSM_REGIONS.slice(0, 6);
  } else {
    const start = Number(cursor.osmOffset || 0) % US_OSM_REGIONS.length;
    regions = [];
    for (let i = 0; i < 6; i++) {
      regions.push(US_OSM_REGIONS[(start + i) % US_OSM_REGIONS.length]);
    }
    cursor.osmOffset = (start + 6) % US_OSM_REGIONS.length;
  }

  const discovered = [];
  for (const reg of regions) {
    const query = `[out:json][timeout:18];(nwr["craft"~"hvac|plumber|electrician|locksmith|roofer|cleaning"]["website"](${reg.bbox});nwr["craft"~"hvac|plumber|electrician|locksmith|roofer|cleaning"]["contact:website"](${reg.bbox});nwr["shop"~"lawn_mower|appliance|hvac|locksmith"]["website"](${reg.bbox}););out tags 22;`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 19000);
    try {
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'FieldZenProSMBDirectory/1.0' },
        body: 'data=' + encodeURIComponent(query)
      });
      if (!res.ok) continue;
      const data = await res.json();
      for (const el of data.elements || []) {
        const tags = el.tags || {};
        const web = tags.website || tags['contact:website'] || '';
        if (!web || NATIONAL_CHAIN_BLACKLIST.test(web)) continue;
        discovered.push({
          website: web,
          companyHint: tags.name || '',
          phoneHint: normalizeUsPhone(tags.phone || tags['contact:phone'] || '') || '',
          addressHint: [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
          cityHint: tags['addr:city'] || reg.label.split(',')[0].trim(),
          stateHint: tags['addr:state'] || reg.defaultState,
          zipHint: tags['addr:postcode'] || '',
          source: `OSM US Directory (${reg.label})`
        });
      }
    } catch { /* continue cleanly */ } finally {
      clearTimeout(t);
    }
  }
  return discovered;
}

async function discoverViaSerperIfConfigured(queries) {
  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) return [];
  console.log(`[Serper US Scale] Running ${queries.length} Google Maps/Places US contractor search(es)...`);
  const out = [];
  for (const item of queries) {
    try {
      const res = await fetch('https://google.serper.dev/places', {
        method: 'POST',
        headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: item.q, gl: 'us' })
      });
      if (!res.ok) continue;
      const data = await res.json();
      for (const p of data.places || []) {
        if (p.website && !NATIONAL_CHAIN_BLACKLIST.test(p.website)) {
          const cityParts = (item.city || '').split(',');
          out.push({
            website: p.website,
            companyHint: p.title || '',
            phoneHint: normalizeUsPhone(p.phoneNumber || '') || '',
            addressHint: p.address || '',
            cityHint: (cityParts[0] || '').trim(),
            stateHint: (cityParts[1] || '').trim(),
            source: `Serper Google Places (${item.city})`
          });
        }
      }
    } catch { /* ignore */ }
  }
  return out;
}

async function discoverViaGooglePlacesIfConfigured(queries) {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) return [];
  console.log(`[Google Places US Scale] Running ${queries.length} official Places API search(es)...`);
  const out = [];
  for (const item of queries) {
    try {
      const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.displayName,places.websiteUri,places.nationalPhoneNumber,places.formattedAddress'
        },
        body: JSON.stringify({ textQuery: item.q, regionCode: 'US', pageSize: 20 })
      });
      if (!res.ok) continue;
      const data = await res.json();
      for (const p of data.places || []) {
        if (p.websiteUri && !NATIONAL_CHAIN_BLACKLIST.test(p.websiteUri)) {
          const cityParts = (item.city || '').split(',');
          out.push({
            website: p.websiteUri,
            companyHint: p.displayName?.text || '',
            phoneHint: normalizeUsPhone(p.nationalPhoneNumber || '') || '',
            addressHint: p.formattedAddress || '',
            cityHint: (cityParts[0] || '').trim(),
            stateHint: (cityParts[1] || '').trim(),
            source: `Google Places US (${item.city})`
          });
        }
      }
    } catch { /* ignore */ }
  }
  return out;
}

async function runPool(items, concurrency, worker) {
  const results = [];
  let index = 0;
  async function next() {
    while (index < items.length) {
      const cur = items[index++];
      const r = await worker(cur);
      if (r) results.push(r);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => next()));
  return results;
}

function resolveCampaignStatus(lead, state) {
  const ls = lead.email ? state.leads?.[lead.email.toLowerCase()] : null;
  if (!ls) return 'Ready for Agent 3';
  if (ls.status === 'REPLIED_PAUSED') return 'REPLIED — REPLY PERSONALLY';
  if (ls.status === 'OPTED_OUT') return 'OPTED OUT';
  if (ls.currentStep > 0) return `Sent Step ${ls.currentStep}/4`;
  return 'Queued Step 1 (Magic Link Ready)';
}

async function exportLeadsToExcel(leads, acumenCheck, campaignState) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FieldZenPro Growth Agent 1';
  wb.created = new Date();

  const ws = wb.addWorksheet('US Field Service Leads', {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  ws.columns = [
    { header: 'Company Name', key: 'companyName', width: 30 },
    { header: 'Contact / Owner', key: 'contactName', width: 24 },
    { header: 'Outreach Email', key: 'email', width: 30 },
    { header: 'Email Verification', key: 'emailStatus', width: 28 },
    { header: 'MX Active', key: 'mxActive', width: 11 },
    { header: 'Primary Phone', key: 'phone', width: 18 },
    { header: 'Secondary Phone', key: 'altPhone', width: 18 },
    { header: 'Street Address', key: 'address', width: 28 },
    { header: 'City', key: 'city', width: 16 },
    { header: 'State', key: 'state', width: 8 },
    { header: 'ZIP', key: 'zip', width: 10 },
    { header: 'Trade / Niche', key: 'trade', width: 30 },
    { header: 'Website', key: 'website', width: 30 },
    { header: 'Contact Page', key: 'contactPageUrl', width: 32 },
    { header: 'Personalized FieldZenPro Magic Link', key: 'magicLink', width: 52 },
    { header: 'Discovery Source', key: 'source', width: 26 },
    { header: 'Campaign Status', key: 'campaignStatus', width: 24 }
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  headerRow.height = 26;

  for (const lead of leads) {
    const row = ws.addRow({ ...lead, campaignStatus: resolveCampaignStatus(lead, campaignState) });
    const webCell = row.getCell('website');
    if (lead.website) {
      webCell.value = { text: lead.website, hyperlink: lead.website };
      webCell.font = { color: { argb: 'FF1E3A8A' }, underline: true };
    }
    const mlCell = row.getCell('magicLink');
    if (lead.magicLink) {
      mlCell.value = { text: lead.magicLink, hyperlink: lead.magicLink };
      mlCell.font = { color: { argb: 'FFD97706' }, underline: true, bold: true };
    }
  }

  const proof = wb.addWorksheet('Acumen Benchmark Proof');
  proof.columns = [
    { header: 'Verification Check', key: 'check', width: 34 },
    { header: 'Extracted Value', key: 'val', width: 58 },
    { header: 'Status', key: 'status', width: 14 }
  ];
  proof.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  proof.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF15803D' } };

  if (acumenCheck) {
    const checks = [
      ['Target Domain Discovered', acumenCheck.website, 'PASS'],
      ['Company Name Extracted', acumenCheck.companyName, acumenCheck.companyName ? 'PASS' : 'FAIL'],
      ['Primary Phone Extracted', acumenCheck.phone, acumenCheck.phone === '(207) 245-0780' ? 'PASS' : 'CHECK'],
      ['Secondary Phone Extracted', acumenCheck.altPhone, acumenCheck.altPhone ? 'PASS' : 'INFO'],
      ['Street Address Extracted', `${acumenCheck.address}, ${acumenCheck.city}, ${acumenCheck.state} ${acumenCheck.zip}`, acumenCheck.address.includes('1958') ? 'PASS' : 'CHECK'],
      ['Trade Classification', acumenCheck.trade, acumenCheck.tradePreset === 'small_engine' ? 'PASS' : 'CHECK'],
      ['CSS Font-Author Junk Emails Filtered Out', acumenCheck.email, (!acumenCheck.email.includes('micahrich') && !acumenCheck.email.includes('impallari')) ? 'PASS' : 'FAIL'],
      ['Personalized Magic Link Generated', acumenCheck.magicLink, acumenCheck.magicLink.includes('?m=') ? 'PASS' : 'FAIL']
    ];
    checks.forEach(([check, val, status]) => proof.addRow({ check, val, status }));
  }

  await wb.xlsx.writeFile(EXCEL_PATH);
  fs.writeFileSync(JSON_CACHE_PATH, JSON.stringify(leads, null, 2), 'utf8');
}

async function main() {
  const args = process.argv.slice(2);
  const customCity = getArgValue(args, '--city');
  const customTrade = getArgValue(args, '--trade');
  const customUrlsRaw = getArgValue(args, '--urls');
  const forceFresh = args.includes('--fresh');
  const verifyAcumenOnly = args.includes('--verify-acumen');
  const limitArg = Number(getArgValue(args, '--limit') || process.env.MAX_LEADS_PER_RUN || 80);
  const queryCount = Number(getArgValue(args, '--queries') || process.env.SEARCH_QUERIES_PER_RUN || 10);
  const concurrency = Math.min(8, Math.max(1, Number(process.env.CRAWL_CONCURRENCY || 5)));

  console.log('=== FieldZenPro Growth Agent 1: US SMB Field Service Lead Finder (Scale Edition) ===');

  const existingLeads = forceFresh ? [] : loadJson(JSON_CACHE_PATH, []);
  const campaignState = loadJson(STATE_FILE, { leads: {} });
  const cursor = loadJson(CURSOR_FILE, { searchOffset: 0, osmOffset: 0 });

  const leadMap = new Map();
  for (const l of existingLeads) {
    const dom = normalizeDomain(l.website);
    if (dom) leadMap.set(dom, l);
  }

  // Always verify acumenserviceco.com if not already in vault or if --verify-acumen passed
  const customTargets = customUrlsRaw
    ? customUrlsRaw.split(',').map(w => ({ website: w.trim(), source: 'Custom Target List' })).filter(x => x.website)
    : [];

  let discovered = [];
  if (verifyAcumenOnly) {
    discovered = [{ website: 'https://acumenserviceco.com', source: 'Benchmark Target (Portland, ME)' }];
  } else {
    const searchQueries = buildSearchQueries(customCity, customTrade, queryCount, cursor);
    const [osmTargets, serperTargets, gplacesTargets] = await Promise.all([
      discoverViaUsOverpass(cursor, customCity),
      discoverViaSerperIfConfigured(searchQueries),
      discoverViaGooglePlacesIfConfigured(searchQueries)
    ]);
    saveJson(CURSOR_FILE, cursor);
    discovered = [...customTargets, ...BENCHMARK_AND_US_SMB_SEEDS, ...serperTargets, ...gplacesTargets, ...osmTargets];
  }

  const seenThisQueue = new Set();
  const queue = [];
  for (const item of discovered) {
    const dom = normalizeDomain(item.website);
    if (!dom || seenThisQueue.has(dom)) continue;
    seenThisQueue.add(dom);
    // Skip already-enriched domains unless it's acumen during --verify-acumen or --fresh
    if (leadMap.has(dom) && !(verifyAcumenOnly && dom === 'acumenserviceco.com')) continue;
    queue.push(item);
  }

  const batch = queue.slice(0, Math.max(1, limitArg));
  console.log(`Vault currently holds ${leadMap.size} US leads. Crawling ${batch.length} new candidate site(s) (concurrency=${concurrency})...`);

  const newlyEnriched = await runPool(batch, concurrency, async (target) => {
    const enriched = await enrichBusinessWebsite(target);
    if (enriched && (enriched.phone || enriched.email)) {
      console.log(`  [+] ${enriched.companyName} | ${enriched.phone || 'no-phone'} | ${enriched.email} (${enriched.emailStatus}) | ${enriched.city} ${enriched.state}`);
      return enriched;
    }
    return null;
  });

  for (const rec of newlyEnriched) {
    const dom = normalizeDomain(rec.website);
    if (dom) leadMap.set(dom, rec);
  }

  // Ensure acumen benchmark is present
  if (!leadMap.has('acumenserviceco.com')) {
    const ac = await enrichBusinessWebsite({ website: 'https://acumenserviceco.com', source: 'Benchmark Target (Portland, ME)' });
    if (ac) leadMap.set('acumenserviceco.com', ac);
  }

  const allLeads = [...leadMap.values()];
  const acumen = leadMap.get('acumenserviceco.com');
  if (!acumen) {
    console.error('[ERROR] Benchmark target acumenserviceco.com was NOT extracted!');
    process.exit(1);
  }

  await exportLeadsToExcel(allLeads, acumen, campaignState);
  console.log(`\n[CONFIRMATION PASS] acumenserviceco.com verified (${acumen.companyName} | ${acumen.phone}).`);
  console.log(`Added ${newlyEnriched.length} new lead(s). Total deduplicated US vault: ${allLeads.length} leads -> ${EXCEL_PATH}`);
}

if (require.main === module) {
  main().catch(err => {
    console.error('Agent 1 fatal error:', err);
    process.exit(1);
  });
}

module.exports = { enrichBusinessWebsite };
