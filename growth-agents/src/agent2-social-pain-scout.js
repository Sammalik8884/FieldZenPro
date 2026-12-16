'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');
const EXCEL_PATH = path.join(OUTPUT_DIR, 'competitor_pain_leads.xlsx');
const JSON_PATH = path.join(OUTPUT_DIR, 'competitor_pain_leads.json');

const COMPETITOR_QUERIES = [
  { competitor: 'Jobber', q: 'Jobber expensive OR price OR complicated OR frustrating', subs: ['HVAC', 'Plumbing', 'smallbusiness', 'sweatystartup', 'landscaping'] },
  { competitor: 'Housecall Pro', q: 'Housecall Pro price increase OR cancel OR buggy OR support', subs: ['HVAC', 'Plumbing', 'electricians', 'smallbusiness', 'sweatystartup'] },
  { competitor: 'ServiceTitan', q: 'ServiceTitan too expensive OR contract OR overkill small shop', subs: ['HVAC', 'Plumbing', 'electricians'] },
  { competitor: 'Workiz / FieldEdge', q: 'Workiz OR FieldEdge frustrating OR switching field service software', subs: ['HVAC', 'Locksmith', 'Appliances', 'smallbusiness'] }
];

function detectPainCategory(text) {
  const lower = text.toLowerCase();
  if (/older tech|50\+|scroll|too many click|menu|complicated|learning curve|truck/.test(lower)) {
    return {
      category: 'Too Complicated for Field Crew / Menu Fatigue',
      hook: 'keeping dispatch and truck check-in on ONE screen with oversized buttons so veteran techs never hunt through menus',
      scoreBoost: 28
    };
  }
  if (/price|expensive|increase|per tech|per user|\$[0-9]{3,}|cost|overpriced/.test(lower)) {
    return {
      category: 'Price Hike / Per-Technician Seat Penalties',
      hook: 'flat team pricing ($49.99/mo for 5 users or $149.99/mo up to 25 users) with zero per-tech surprises',
      scoreBoost: 25
    };
  }
  if (/contract|locked in|cancel|12 month|24 month|onboarding/.test(lower)) {
    return {
      category: 'Contract Lock-In & Slow Setup',
      hook: 'month-to-month freedom and an instant zero-signup sandbox you can test in 10 seconds',
      scoreBoost: 22
    };
  }
  if (/custom|workflow|rigid|doesn't fit|missing|inventory|offline|signal/.test(lower)) {
    return {
      category: 'Rigid Workflow / Offline & Custom Field Gaps',
      hook: 'customizing the exact fields, terminology, and offline truck checklist around how your shop already runs',
      scoreBoost: 24
    };
  }
  return {
    category: 'Actively Evaluating FSM Alternatives',
    hook: 'running your shop on one simple screen customized to your exact workflow without enterprise bloat',
    scoreBoost: 15
  };
}

function buildHumanPersonalMessage(item, pain) {
  const authorClean = item.author && item.author !== '[deleted]' ? item.author : 'there';
  return [
    `Hey ${authorClean} — saw your post in ${item.community} about ${item.competitor} ("${item.title.slice(0, 65)}${item.title.length > 65 ? '...' : ''}").`,
    `A lot of 2-20 truck owners hit that exact wall. I actually built FieldZenPro specifically after losing a veteran shop owner over screen-hopping, so we focused 100% on ${pain.hook}.`,
    `If you ever want to poke around without talking to a salesperson or even typing an email, there's an instant preloaded sandbox right on https://fieldzenpro.com/try — happy to custom-tweak any fields for your shop free if it's useful!`
  ].join('\n\n');
}

async function fetchRedditPublicFeed(competitor, subreddit, query) {
  const url = `https://www.reddit.com/r/${subreddit}/search.json?q=${encodeURIComponent(query)}&restrict_sr=1&sort=new&limit=8`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'windows:fieldzenpro.research.assistant:v1.0 (manual founder research)',
        'Accept': 'application/json'
      }
    });
    // Strictly respect rate limits or blocks — never bypass
    if (!res.ok) return [];
    const data = await res.json();
    const children = data?.data?.children || [];
    return children.map(c => c.data).filter(Boolean).map(post => ({
      platform: 'Reddit',
      community: `r/${post.subreddit || subreddit}`,
      author: post.author || 'contractor_owner',
      authorProfileUrl: post.author && post.author !== '[deleted]' ? `https://www.reddit.com/user/${post.author}` : '',
      competitor,
      title: post.title || '',
      snippet: String(post.selftext || post.title || '').replace(/\s+/g, ' ').trim().slice(0, 320),
      url: `https://www.reddit.com${post.permalink}`,
      createdAt: post.created_utc ? new Date(post.created_utc * 1000).toISOString().slice(0, 10) : ''
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHnPublicDiscussions() {
  // Public Algolia Hacker News API (100% open JSON API, zero bot gate) for SMB field service / ServiceTitan / Jobber complaints
  const queries = ['ServiceTitan expensive', 'Jobber field service', 'Housecall Pro'];
  const items = [];
  for (const q of queries) {
    try {
      const res = await fetch(`https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(q)}&tags=(story,comment)&hitsPerPage=6`);
      if (!res.ok) continue;
      const data = await res.json();
      for (const hit of data.hits || []) {
        const rawText = String(hit.comment_text || hit.title || hit.story_title || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&#x27;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/\s+/g, ' ')
          .trim();
        if (!rawText) continue;
        const comp = /servicetitan/i.test(rawText) ? 'ServiceTitan' : (/housecall/i.test(rawText) ? 'Housecall Pro' : 'Jobber');
        items.push({
          platform: 'HN / Public Tech & Founder Forum',
          community: 'Hacker News SMB Thread',
          author: hit.author || 'founder',
          authorProfileUrl: hit.author ? `https://news.ycombinator.com/user?id=${hit.author}` : '',
          competitor: comp,
          title: hit.story_title || hit.title || `${comp} Field Service Discussion`,
          snippet: rawText.slice(0, 320),
          url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
          createdAt: (hit.created_at || '').slice(0, 10)
        });
      }
    } catch { /* ignore */ }
  }
  return items;
}

async function main() {
  console.log('=== FieldZenPro Growth Agent 2: Competitor-Churn & Social Complaint Scout ===');
  const rawFindings = [];

  const existing = fs.existsSync(JSON_PATH)
    ? (() => { try { return JSON.parse(fs.readFileSync(JSON_PATH, 'utf8')); } catch { return []; } })()
    : [];
  const existingByUrl = new Map(existing.map(e => [e.threadUrl, e]));

  for (const group of COMPETITOR_QUERIES) {
    for (const sub of group.subs) {
      const posts = await fetchRedditPublicFeed(group.competitor, sub, group.competitor);
      rawFindings.push(...posts);
    }
  }

  const hnFindings = await fetchHnPublicDiscussions();
  rawFindings.push(...hnFindings);

  // Deduplicate by URL and filter to genuine frustration / alternative-seeking posts
  const seenUrls = new Set();
  const enriched = [];

  for (const item of rawFindings) {
    if (!item.url || seenUrls.has(item.url)) continue;
    if (item.author === 'AutoModerator' || item.author === '[deleted]') continue;
    seenUrls.add(item.url);

    const fullText = `${item.title} ${item.snippet}`;
    const pain = detectPainCategory(fullText);
    const hasSwitchSignal = /switch|alternative|leaving|hate|expensive|overkill|frustrat|looking for|recommend|price|complicated/i.test(fullText);
    const intentScore = Math.min(98, 55 + pain.scoreBoost + (hasSwitchSignal ? 14 : 0));

    enriched.push({
      intentScore,
      competitor: item.competitor,
      painCategory: pain.category,
      platform: item.platform,
      community: item.community,
      author: item.author,
      authorProfileUrl: item.authorProfileUrl,
      postDate: item.createdAt,
      title: item.title,
      complaintSnippet: item.snippet,
      threadUrl: item.url,
      personalOutreachDraft: buildHumanPersonalMessage(item, pain),
      status: existingByUrl.get(item.url)?.status || 'Ready for Personal Manual DM'
    });
  }

  // Carry forward previously saved leads not in today's feed window
  for (const old of existing) {
    if (old.threadUrl && !seenUrls.has(old.threadUrl)) {
      seenUrls.add(old.threadUrl);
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
    { header: 'Primary Pain Point', key: 'painCategory', width: 34 },
    { header: 'Platform', key: 'platform', width: 18 },
    { header: 'Community', key: 'community', width: 20 },
    { header: 'Author / Handle', key: 'author', width: 20 },
    { header: 'Post Date', key: 'postDate', width: 13 },
    { header: 'Thread Title', key: 'title', width: 38 },
    { header: 'Complaint Quote / Context', key: 'complaintSnippet', width: 48 },
    { header: 'Direct Thread Link', key: 'threadUrl', width: 38 },
    { header: 'Author Profile (Send Personal DM)', key: 'authorProfileUrl', width: 36 },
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

  await wb.xlsx.writeFile(EXCEL_PATH);
  fs.writeFileSync(JSON_PATH, JSON.stringify(enriched, null, 2), 'utf8');
  console.log(`Discovered & scored ${enriched.length} real social competitor-complaint leads.`);
  console.log(`Exported manual personal outreach workbook to: ${EXCEL_PATH}`);
}

if (require.main === module) {
  main().catch(err => {
    console.error('Agent 2 error:', err);
    process.exit(1);
  });
}
