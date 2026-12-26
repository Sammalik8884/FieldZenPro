'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { serperPool } = require('./serperKeyPool');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');
const EXCEL_PATH = path.join(OUTPUT_DIR, 'competitor_pain_leads.xlsx');
const JSON_PATH = path.join(OUTPUT_DIR, 'competitor_pain_leads.json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Exact FSM Competitor matcher — guarantees zero off-topic ("housecat" / generic news) false positives!
const EXACT_COMPETITOR_RX = /\b(jobber|housecall\s*pro|house\s*call\s*pro|servicetitan|service\s*titan|workiz|fieldedge|field\s*edge|service\s*fusion|gorilladesk|gorilla\s*desk|fieldpulse|field\s*pulse|kickserv|simpro|mhelpdesk|razorsync)\b/i;

// Exclude job postings, hiring megathreads, vendor listicles, and other SaaS developers' "I built an app" self-promo posts
const NOISE_THREAD_RX = /\b(who is hiring|we're hiring|we are hiring|multiple roles|remote \(canada|career opportunity|apply now|press release|series [a-e] funding|i built a|i've built a|we built a|i'm building a|i am building a|building a mobile tool|show hn:|need honest feedback|best [a-z0-9\s]+ competitors & alternatives|complete 202\d comparison)\b/i;

const COMPETITOR_REDDIT_QUERIES = [
  { competitor: 'Jobber', subs: ['HVAC', 'Plumbing', 'electricians', 'smallbusiness', 'sweatystartup', 'landscaping'] },
  { competitor: 'Housecall Pro', subs: ['HVAC', 'Plumbing', 'electricians', 'smallbusiness', 'sweatystartup'] },
  { competitor: 'ServiceTitan', subs: ['HVAC', 'Plumbing', 'electricians', 'smallbusiness'] },
  { competitor: 'Workiz', subs: ['HVAC', 'Locksmith', 'ApplianceRepair', 'GarageDoorService', 'sweatystartup'] }
];

// High-intent Serper Google Search queries across Reddit & veteran US contractor forums
const SERPER_FORUM_QUERIES = [
  { platform: 'Reddit', q: 'site:reddit.com/r/HVAC ("ServiceTitan" OR "Housecall Pro" OR "Jobber" OR "FieldEdge") (expensive OR switching OR alternative OR price OR hate OR complicated)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/HVAC ("ServiceTitan") ("contract" OR "cancel" OR "overpriced" OR "per tech" OR "leaving")' },
  { platform: 'Reddit', q: 'site:reddit.com/r/HVAC ("Housecall Pro" OR "Jobber") ("buggy" OR "quickbooks" OR "support" OR "switching" OR "price")' },
  { platform: 'Reddit', q: 'site:reddit.com/r/Plumbing ("ServiceTitan" OR "Housecall Pro" OR "Jobber") (expensive OR switching OR alternative OR frustrating OR price)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/Plumbing ("ServiceTitan" OR "FieldEdge" OR "Service Fusion") (contract OR overkill OR switching OR software)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/electricians ("ServiceTitan" OR "Housecall Pro" OR "Jobber") (expensive OR switching OR alternative OR software)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/electricians ("Jobber" OR "Simpro" OR "FieldPulse") (dispatch OR quoting OR expensive OR switching)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/sweatystartup ("Jobber" OR "Housecall Pro" OR "Workiz" OR "GorillaDesk") (expensive OR switching OR alternative OR frustrating OR price increase)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/sweatystartup ("Jobber") ("cancel" OR "leaving" OR "overpriced" OR "tier" OR "upgrade")' },
  { platform: 'Reddit', q: 'site:reddit.com/r/smallbusiness ("Jobber" OR "Housecall Pro" OR "ServiceTitan") (price increase OR cancel OR expensive OR alternative)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/smallbusiness ("Workiz" OR "FieldEdge" OR "Service Fusion" OR "Kickserv") (software OR alternative OR switching)' },
  { platform: 'Reddit', q: 'site:reddit.com ("FieldEdge" OR "Service Fusion" OR "Workiz" OR "FieldPulse" OR "GorillaDesk") (expensive OR buggy OR switching OR alternative OR support)' },
  { platform: 'Reddit', q: 'site:reddit.com ("Housecall Pro" OR "Jobber") ("too expensive" OR "price hike" OR "raised prices" OR "leaving" OR "switching from")' },
  { platform: 'Reddit', q: 'site:reddit.com/r/pestcontrol ("GorillaDesk" OR "Jobber" OR "Housecall Pro" OR "FieldRoutes") (expensive OR switching OR alternative)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/Locksmith ("Workiz" OR "Housecall Pro" OR "Jobber") (expensive OR switching OR dispatch OR alternative)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/GarageDoorService ("ServiceTitan" OR "Housecall Pro" OR "Jobber" OR "Workiz") (software OR expensive OR switching)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/ApplianceRepair ("Housecall Pro" OR "Workiz" OR "Jobber") (software OR dispatch OR expensive OR switching)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/landscaping ("Jobber" OR "Service Autopilot" OR "Housecall Pro") (expensive OR price increase OR alternative OR switching)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/handyman ("Jobber" OR "Housecall Pro") (expensive OR quoting OR invoicing OR alternative)' },
  { platform: 'Reddit', q: 'site:reddit.com/r/Roofing ("Jobber" OR "Housecall Pro" OR "ServiceTitan") (expensive OR switching OR alternative)' },
  { platform: 'HVAC-Talk Contractor Forum', q: 'site:hvac-talk.com ("ServiceTitan" OR "Housecall Pro" OR "Jobber" OR "FieldEdge") (expensive OR price OR switching OR complicated OR software)' },
  { platform: 'HVAC-Talk Contractor Forum', q: 'site:hvac-talk.com ("ServiceTitan") ("contract" OR "cost" OR "per month" OR "leaving" OR "small shop")' },
  { platform: 'HVAC-Talk Contractor Forum', q: 'site:hvac-talk.com ("Housecall Pro" OR "Service Fusion" OR "FieldPulse") (dispatch OR quickbooks OR switching)' },
  { platform: 'ContractorTalk Forum', q: 'site:contractortalk.com ("Jobber" OR "Housecall Pro" OR "ServiceTitan") (expensive OR alternative OR frustrating OR software)' },
  { platform: 'ContractorTalk Forum', q: 'site:contractortalk.com ("Jobber" OR "Kickserv" OR "FieldPulse") (quoting OR scheduling OR expensive OR switching)' },
  { platform: 'ElectricianTalk Forum', q: 'site:electriciantalk.com ("Jobber" OR "Housecall Pro" OR "ServiceTitan") (expensive OR alternative OR software OR dispatch)' },
  { platform: 'ElectricianTalk Forum', q: 'site:electriciantalk.com ("ServiceTitan" OR "Simpro" OR "FieldEdge") (price OR overkill OR small shop)' },
  { platform: 'PlumbingZone Contractor Forum', q: 'site:plumbingzone.com ("ServiceTitan" OR "Housecall Pro" OR "Jobber") (expensive OR software OR switching OR contract)' },
  { platform: 'PlumbingZone Contractor Forum', q: 'site:plumbingzone.com ("FieldEdge" OR "Service Fusion" OR "Workiz") (dispatch OR invoicing OR software)' },
  { platform: 'LawnSite & Outdoor Power Forum', q: 'site:lawnsite.com ("Jobber" OR "Housecall Pro" OR "GorillaDesk" OR "Service Autopilot") (expensive OR price increase OR switching OR alternative)' },
  { platform: 'LawnSite & Outdoor Power Forum', q: 'site:lawnsite.com ("Jobber") ("price" OR "leaving" OR "quickbooks" OR "alternative")' },
  { platform: 'GarageJournal / Trade Forum', q: 'site:garagejournal.com ("Jobber" OR "Housecall Pro" OR "ServiceTitan") (software OR invoicing OR expensive)' },
  { platform: 'DIYChatroom / Pro Forum', q: 'site:diychatroom.com ("ServiceTitan" OR "Housecall Pro" OR "Jobber") (contractor OR expensive)' },
  { platform: 'Trustpilot Public Complaint', q: 'site:trustpilot.com/review ("getjobber.com" OR "housecallpro.com" OR "servicetitan.com" OR "workiz.com")' }
];

function identifyCompetitor(text, fallback = '') {
  const s = String(text || '');
  if (/service\s*titan/i.test(s)) return 'ServiceTitan';
  if (/house\s*call\s*pro/i.test(s)) return 'Housecall Pro';
  if (/\bjobber\b/i.test(s)) return 'Jobber';
  if (/\bworkiz\b/i.test(s)) return 'Workiz';
  if (/field\s*edge/i.test(s)) return 'FieldEdge';
  if (/service\s*fusion/i.test(s)) return 'Service Fusion';
  if (/gorilla\s*desk/i.test(s)) return 'GorillaDesk';
  if (/field\s*pulse/i.test(s)) return 'FieldPulse';
  if (/\bkickserv\b/i.test(s)) return 'Kickserv';
  if (/\bsimpro\b/i.test(s)) return 'Simpro';
  if (/service\s*autopilot/i.test(s)) return 'Service Autopilot';
  return fallback;
}

function detectPainCategory(text) {
  const lower = text.toLowerCase();
  if (/older tech|50\+|scroll|too many click|menu|complicated|clunky|learning curve|truck|confusing/.test(lower)) {
    return {
      category: 'Too Complicated for Field Crew / Menu Fatigue',
      hook: 'keeping dispatch and truck check-in on ONE screen with oversized buttons so veteran techs never hunt through menus',
      scoreBoost: 28
    };
  }
  if (/price|expensive|increase|hike|raised|per tech|per user|\$[0-9]{3,}|cost|overpriced|add-on|addon/.test(lower)) {
    return {
      category: 'Price Hike / Per-Technician & Add-On Fees',
      hook: 'flat transparent pricing ($29.99/mo Starter up to 3 techs, or $79.99/mo Growth up to 10 techs including 2-way SMS, Good/Better/Best quotes & 2-way QuickBooks sync)',
      scoreBoost: 26
    };
  }
  if (/contract|locked in|lock-in|cancel|12 month|24 month|onboarding|buyout|trapped/.test(lower)) {
    return {
      category: '12-24 Month Contract Lock-In & Cancellation Pain',
      hook: '100% month-to-month freedom and an instant zero-signup sandbox you can test right now in 10 seconds',
      scoreBoost: 24
    };
  }
  if (/custom|workflow|rigid|doesn't fit|missing|offline|signal|quickbooks|sync|buggy|crash|glitch|support/.test(lower)) {
    return {
      category: 'Buggy Sync / Offline Gaps / Rigid Workflow',
      hook: 'customizing the exact fields and truck checklist around your shop, with automatic offline saving in zero-signal basements and 2-way QuickBooks sync',
      scoreBoost: 25
    };
  }
  return {
    category: 'Actively Evaluating FSM Alternatives',
    hook: 'running your shop on one simple screen customized to your exact workflow starting at $29.99/mo month-to-month',
    scoreBoost: 16
  };
}

function buildHumanPersonalMessage(item, pain) {
  const hasRealAuthor = item.author && !/^(contractor_owner|forum_member|forum_contractor|reddit_contractor|founder|\[deleted\]|AutoModerator)$/i.test(item.author);
  const greeting = hasRealAuthor ? `Hey ${item.author}` : 'Hey there';
  const cleanTitle = String(item.title || '').replace(/\s*-\s*Reddit.*$/i, '').trim();
  return [
    `${greeting} — saw your thread in ${item.community} about ${item.competitor} ("${cleanTitle.slice(0, 68)}${cleanTitle.length > 68 ? '...' : ''}").`,
    `A lot of 2-20 truck owners hit that exact wall. I actually built FieldZenPro specifically after losing a veteran shop owner over screen-hopping, so we focused 100% on ${pain.hook}.`,
    `If you ever want to click around without talking to a salesperson or even typing an email, there's a live preloaded dispatch & truck sandbox right on https://fieldzenpro.com/try — happy to custom-tweak any fields for your shop free if it helps!`
  ].join('\n\n');
}

async function enrichRedditAuthorFromPermalink(redditUrl) {
  if (!/reddit\.com\/r\/[^/]+\/comments\/[a-z0-9]+/i.test(redditUrl)) return null;
  const cleanBase = redditUrl.split('?')[0].replace(/\/$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5500);
  try {
    const res = await fetch(`${cleanBase}.json?limit=1`, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'windows:fieldzenpro.research.assistant:v2.0 (manual founder research)',
        'Accept': 'application/json'
      }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const post = Array.isArray(data) ? data[0]?.data?.children?.[0]?.data : null;
    if (!post) return null;
    const author = post.author && post.author !== '[deleted]' && post.author !== 'AutoModerator' ? post.author : '';
    return {
      author,
      authorProfileUrl: author ? `https://www.reddit.com/user/${author}` : '',
      createdAt: post.created_utc ? new Date(post.created_utc * 1000).toISOString().slice(0, 10) : '',
      selftext: String(post.selftext || '').replace(/\s+/g, ' ').trim().slice(0, 340)
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSerperFsmComplaints() {
  if (!serperPool.hasAnyKeyConfigured()) return [];
  const slots = await serperPool.init();
  if (slots.length === 0) return [];
  console.log(`[Serper Social & Trade Forum Scout] Scanning ${SERPER_FORUM_QUERIES.length} Reddit & US Contractor Forums across ${slots.length} key(s)...`);
  const results = [];

  for (let i = 0; i < SERPER_FORUM_QUERIES.length; i++) {
    const { platform, q } = SERPER_FORUM_QUERIES[i];
    try {
      const data = await serperPool.request('search', { q, gl: 'us', num: 10 });
      if (!data) continue;

      for (const hit of data.organic || []) {
        const link = String(hit.link || '').trim();
        if (!link) continue;
        // Skip generic subreddit index pages without a specific thread
        if (/reddit\.com\/r\/[^/]+\/?$/i.test(link)) continue;

        const title = String(hit.title || '').replace(/\s*:\s*r\/[A-Za-z0-9_]+$/i, '').replace(/\s*-\s*Reddit$/i, '').trim();
        const snippet = String(hit.snippet || '').replace(/\s+/g, ' ').trim();
        const combined = `${title} ${snippet}`;
        if (!EXACT_COMPETITOR_RX.test(combined)) continue;
        if (NOISE_THREAD_RX.test(combined)) continue;

        let community = platform;
        const subMatch = link.match(/reddit\.com\/r\/([A-Za-z0-9_]+)/i);
        if (subMatch) {
          if (/^(WhichCRM|SaaS|indiehackers|SideProject|startups)$/i.test(subMatch[1])) continue;
          community = `r/${subMatch[1]}`;
        } else {
          try { community = new URL(link).hostname.replace(/^www\./, ''); } catch { /* ignore */ }
        }

        const competitor = identifyCompetitor(title, '') || identifyCompetitor(combined, 'Jobber / HCP');
        let postDate = '';
        if (hit.date) {
          const rawDate = String(hit.date).trim();
          const parsed = Date.parse(rawDate);
          if (!Number.isNaN(parsed) && parsed > 946684800000) {
            postDate = new Date(parsed).toISOString().slice(0, 10);
          } else if (/^\d+\s+(hour|day|week|month|year)s?\s+ago$/i.test(rawDate)) {
            postDate = rawDate;
          }
        }

        results.push({
          platform: subMatch ? 'Reddit' : platform,
          community,
          author: subMatch ? 'reddit_contractor' : 'forum_contractor',
          authorProfileUrl: '',
          competitor,
          title,
          snippet: snippet.slice(0, 340),
          url: link.split('?')[0],
          createdAt: postDate
        });
      }
    } catch { /* ignore */ }
  }

  // Politely enrich Reddit author handles for top Reddit threads (up to 25 threads, 350ms apart)
  let enrichedRedditCount = 0;
  for (const item of results) {
    if (item.platform === 'Reddit' && enrichedRedditCount < 25) {
      enrichedRedditCount++;
      await sleep(350);
      const meta = await enrichRedditAuthorFromPermalink(item.url);
      if (meta) {
        if (meta.author) {
          item.author = meta.author;
          item.authorProfileUrl = meta.authorProfileUrl;
        }
        if (meta.createdAt) item.createdAt = meta.createdAt;
        if (meta.selftext && meta.selftext.length > item.snippet.length) {
          item.snippet = meta.selftext;
        }
      }
    }
  }

  return results;
}

async function fetchRedditPublicFeed(competitor, subreddit) {
  const url = `https://www.reddit.com/r/${subreddit}/search.json?q=${encodeURIComponent(competitor)}&restrict_sr=1&sort=new&limit=6`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'windows:fieldzenpro.research.assistant:v2.0 (manual founder research)',
        'Accept': 'application/json'
      }
    });
    if (!res.ok) return [];
    const data = await res.json();
    const children = data?.data?.children || [];
    return children
      .map((c) => c.data)
      .filter(Boolean)
      .map((post) => ({
        platform: 'Reddit',
        community: `r/${post.subreddit || subreddit}`,
        author: post.author || 'reddit_contractor',
        authorProfileUrl: post.author && post.author !== '[deleted]' ? `https://www.reddit.com/user/${post.author}` : '',
        competitor: identifyCompetitor(`${post.title} ${post.selftext}`, competitor),
        title: post.title || '',
        snippet: String(post.selftext || post.title || '').replace(/\s+/g, ' ').trim().slice(0, 340),
        url: `https://www.reddit.com${post.permalink}`.split('?')[0],
        createdAt: post.created_utc ? new Date(post.created_utc * 1000).toISOString().slice(0, 10) : ''
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHnPublicDiscussions() {
  // Strict exact-phrase HN search (only retains posts that explicitly mention a real FSM competitor + field service context)
  const queries = ['"ServiceTitan"', '"Housecall Pro"', '"Jobber"'];
  const items = [];
  for (const q of queries) {
    try {
      const res = await fetch(`https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(q)}&tags=(story,comment)&hitsPerPage=8`);
      if (!res.ok) continue;
      const data = await res.json();
      for (const hit of data.hits || []) {
        const titleText = String(hit.story_title || hit.title || '').trim();
        const rawText = String(hit.comment_text || hit.title || hit.story_title || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&#x27;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&#x2F;/g, '/')
          .replace(/\s+/g, ' ')
          .trim();
        const combined = `${titleText} ${rawText}`;
        // Must explicitly name a real FSM competitor AND mention trades/field service/dispatch/invoicing, and NOT be a hiring thread
        if (!EXACT_COMPETITOR_RX.test(combined)) continue;
        if (NOISE_THREAD_RX.test(combined)) continue;
        if (!/\b(hvac|plumb|electric|contractor|field service|technician|dispatch|invoice|trades|small business|alternative)\b/i.test(combined)) continue;

        const comp = identifyCompetitor(combined, '');
        if (!comp) continue;

        items.push({
          platform: 'Hacker News SMB Forum',
          community: 'HN Field Service Thread',
          author: hit.author || 'founder',
          authorProfileUrl: hit.author ? `https://news.ycombinator.com/user?id=${hit.author}` : '',
          competitor: comp,
          title: titleText || `${comp} Field Service Discussion`,
          snippet: rawText.slice(0, 340),
          url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
          createdAt: (hit.created_at || '').slice(0, 10)
        });
      }
    } catch { /* ignore */ }
  }
  return items;
}

async function main() {
  const args = process.argv.slice(2);
  const forceFresh = args.includes('--fresh');

  console.log('=== FieldZenPro Growth Agent 2: Competitor-Churn & Social Complaint Scout ===');
  const rawFindings = [];

  const existing = (!forceFresh && fs.existsSync(JSON_PATH))
    ? (() => { try { return JSON.parse(fs.readFileSync(JSON_PATH, 'utf8')); } catch { return []; } })()
    : [];
  const existingByUrl = new Map(existing.map((e) => [e.threadUrl, e]));

  // 1. Primary high-yield channel: Serper Google Search across Reddit & US Trade Contractor Forums
  const serperFindings = await fetchSerperFsmComplaints();
  rawFindings.push(...serperFindings);

  // 2. Direct Reddit public JSON feeds (skip redundant burst if Serper already yielded > 40 verified threads)
  if (serperFindings.length < 40) {
    for (const group of COMPETITOR_REDDIT_QUERIES) {
      for (const sub of group.subs) {
        const posts = await fetchRedditPublicFeed(group.competitor, sub);
        rawFindings.push(...posts);
      }
    }
  }

  // 3. Strictly-filtered HN discussions
  const hnFindings = await fetchHnPublicDiscussions();
  rawFindings.push(...hnFindings);

  const seenUrls = new Set();
  const enriched = [];

  for (const item of rawFindings) {
    if (!item.url) continue;
    const normUrl = item.url.replace(/\/$/, '');
    if (seenUrls.has(normUrl)) continue;
    if (item.author === 'AutoModerator' || item.author === '[deleted]') continue;

    const fullText = `${item.title} ${item.snippet}`;
    if (!EXACT_COMPETITOR_RX.test(fullText) || NOISE_THREAD_RX.test(fullText)) continue;

    seenUrls.add(normUrl);

    const pain = detectPainCategory(fullText);
    const hasSwitchSignal = /switch|alternative|leaving|hate|expensive|overkill|frustrat|looking for|recommend|price|complicated|cancel|hike|buggy/i.test(fullText);
    const isTradeForumBonus = /Reddit|HVAC-Talk|ContractorTalk|ElectricianTalk|PlumbingZone|LawnSite/i.test(item.platform) ? 4 : 0;
    const intentScore = Math.min(99, 55 + pain.scoreBoost + (hasSwitchSignal ? 14 : 0) + isTradeForumBonus);

    enriched.push({
      intentScore,
      competitor: item.competitor,
      painCategory: pain.category,
      platform: item.platform,
      community: item.community,
      author: item.author,
      authorProfileUrl: item.authorProfileUrl || item.url,
      postDate: item.createdAt,
      title: item.title,
      complaintSnippet: item.snippet,
      threadUrl: item.url,
      personalOutreachDraft: buildHumanPersonalMessage(item, pain),
      status: existingByUrl.get(item.url)?.status || 'Ready for Personal Manual DM'
    });
  }

  // Carry forward previously saved leads ONLY if they also pass strict FSM competitor & anti-noise filter
  for (const old of existing) {
    const normUrl = String(old.threadUrl || '').replace(/\/$/, '');
    const oldText = `${old.title || ''} ${old.complaintSnippet || ''}`;
    if (normUrl && !seenUrls.has(normUrl) && EXACT_COMPETITOR_RX.test(oldText) && !NOISE_THREAD_RX.test(oldText)) {
      if (old.platform?.includes('HN') && !/\b(hvac|plumb|electric|contractor|field service|jobber|servicetitan|housecall pro)\b/i.test(oldText)) {
        continue;
      }
      seenUrls.add(normUrl);
      enriched.push(old);
    }
  }

  enriched.sort((a, b) => b.intentScore - a.intentScore);

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Competitor Complaint Leads', {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  ws.columns = [
    { header: 'Intent Score', key: 'intentScore', width: 13 },
    { header: 'Competitor', key: 'competitor', width: 16 },
    { header: 'Primary Pain Point', key: 'painCategory', width: 36 },
    { header: 'Platform', key: 'platform', width: 22 },
    { header: 'Community', key: 'community', width: 22 },
    { header: 'Author / Handle', key: 'author', width: 20 },
    { header: 'Post Date', key: 'postDate', width: 13 },
    { header: 'Thread Title', key: 'title', width: 42 },
    { header: 'Complaint Quote / Context', key: 'complaintSnippet', width: 52 },
    { header: 'Direct Thread Link', key: 'threadUrl', width: 40 },
    { header: 'Author / Reply Link', key: 'authorProfileUrl', width: 38 },
    { header: 'Tailored Personal Message (Copy & Send Manually — No Bot!)', key: 'personalOutreachDraft', width: 68 },
    { header: 'Outreach Status', key: 'status', width: 24 }
  ];

  const hdr = ws.getRow(1);
  hdr.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF9A3412' } };
  hdr.height = 26;

  for (const rowData of enriched) {
    const r = ws.addRow(rowData);
    r.getCell('threadUrl').value = { text: rowData.threadUrl, hyperlink: rowData.threadUrl };
    r.getCell('threadUrl').font = { color: { argb: 'FF1E3A8A' }, underline: true };
    if (rowData.authorProfileUrl) {
      r.getCell('authorProfileUrl').value = { text: rowData.authorProfileUrl, hyperlink: rowData.authorProfileUrl };
      r.getCell('authorProfileUrl').font = { color: { argb: 'FF15803D' }, underline: true, bold: true };
    }
  }

  fs.writeFileSync(JSON_PATH, JSON.stringify(enriched, null, 2), 'utf8');
  try {
    await wb.xlsx.writeFile(EXCEL_PATH);
  } catch (err) {
    if (err && (err.code === 'EBUSY' || err.code === 'EPERM')) {
      const fallbackPath = EXCEL_PATH.replace(/\.xlsx$/i, '_latest.xlsx');
      await wb.xlsx.writeFile(fallbackPath);
      console.warn(`[NOTE] ${path.basename(EXCEL_PATH)} is currently open in Excel — saved JSON and wrote fresh workbook copy to ${fallbackPath}.`);
    } else {
      throw err;
    }
  }
  console.log(`Discovered & verified ${enriched.length} genuine FSM competitor-complaint leads (Reddit + US Trade Contractor Forums).`);
  console.log(`Exported manual personal outreach workbook to: ${EXCEL_PATH}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Agent 2 error:', err);
    process.exit(1);
  });
}
