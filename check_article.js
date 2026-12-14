'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = __dirname;
const frontendDir = path.join(repoRoot, 'frontend');
const pubDir = path.join(frontendDir, 'public');
const vercelPath = path.join(frontendDir, 'vercel.json');
const sitemapPath = path.join(pubDir, 'sitemap.xml');
const robotsPath = path.join(pubDir, 'robots.txt');
const spaIndexPath = path.join(frontendDir, 'app.html');

const utilitySet = new Set([
  'privacy.html',
  'terms.html',
  'security.html',
  'gdpr.html',
  'careers.html',
  'changelog.html',
  'roadmap.html'
]);

const expectedProductDims = new Map([
  ['assets.PNG', [1351, 635]],
  ['audit and logs.PNG', [1361, 614]],
  ['billing.PNG', [1357, 613]],
  ['categories.PNG', [1364, 635]],
  ['checklist template builder.PNG', [1351, 622]],
  ['contracts and amcs.PNG', [1362, 623]],
  ['customers.PNG', [1366, 627]],
  ['dashboard.PNG', [1366, 594]],
  ['dashboard1.PNG', [1364, 631]],
  ['dashboard2.PNG', [1366, 610]],
  ['guide.PNG', [1366, 621]],
  ['inventory.PNG', [1355, 615]],
  ['invoices and billing.PNG', [1366, 622]],
  ['my job.PNG', [1362, 624]],
  ['payroll and compensation.PNG', [1360, 623]],
  ['procurements.PNG', [1366, 628]],
  ['products and services.PNG', [1361, 636]],
  ['sales and quotes.PNG', [1356, 627]],
  ['sites and location.PNG', [1366, 608]],
  ['sync dashboard.PNG', [1361, 620]],
  ['user and roles.PNG', [1363, 625]],
  ['workorders.PNG', [1364, 625]]
]);

const spaRoutes = new Set([
  '/app',
  '/login',
  '/signup',
  '/try',
  '/super-admin',
  '/dashboard',
  '/portal',
  '/forgot-password',
  '/reset-password'
]);

const errors = [];
const warnings = [];

function err(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&middot;/g, '·')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&rarr;/g, '→')
    .replace(/&copy;/g, '©');
}

function stripText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z0-9#]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(txt) {
  return txt.toLowerCase().match(/[a-z0-9']+/g) || [];
}

function sixGrams(words) {
  const set = new Set();
  for (let i = 0; i <= words.length - 6; i++) {
    set.add(words.slice(i, i + 6).join(' '));
  }
  return set;
}

// 1. Validate vercel.json
let vercel = null;
const redirectSources = new Map();
try {
  vercel = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));
  if (vercel.trailingSlash !== false) err('vercel.json: trailingSlash must be false');
  const hostRedir = (vercel.redirects || []).find(r => r.source === '/:path*' && (r.has || []).some(h => h.value === 'www.fieldzenpro.com'));
  if (!hostRedir) err('vercel.json: missing www -> apex permanent redirect rule');
  for (const r of vercel.redirects || []) {
    if (r.permanent !== true && r.statusCode !== 301) {
      err(`vercel.json: redirect ${r.source} -> ${r.destination} is not permanent`);
    }
    if (r.source && r.source.startsWith('/') && !r.source.includes(':')) {
      redirectSources.set(r.source, r.destination);
    }
  }
  const hasLoginRewrite = (vercel.rewrites || []).some(r => r.source === '/login' && r.destination === '/app');
  if (!hasLoginRewrite) err('vercel.json: missing cleanUrl rewrite /login -> /app');
  const hasHtmlRewriteDest = (vercel.rewrites || []).some(r => r.destination && r.destination.endsWith('.html'));
  if (hasHtmlRewriteDest) err('vercel.json: rewrite destination must use cleanUrl (/app), not .html, when cleanUrls=true');
  const hasRootRewrite = (vercel.rewrites || []).some(r => r.source === '/');
  if (hasRootRewrite) err('vercel.json: must NOT rewrite / away from static public/index.html');
} catch (e) {
  err(`vercel.json parse/read error: ${e.message}`);
}

// 2. Validate robots.txt
try {
  const robots = fs.readFileSync(robotsPath, 'utf8');
  if (/Disallow:\s*\/(login|signup|forgot-password|reset-password)/i.test(robots)) {
    err('robots.txt must not Disallow auth routes (let meta noindex/X-Robots-Tag work)');
  }
  if (/Crawl-delay:/i.test(robots)) err('robots.txt should not contain Crawl-delay');
  if (!/Sitemap:\s*https:\/\/fieldzenpro\.com\/sitemap\.xml/i.test(robots)) {
    err('robots.txt missing https://fieldzenpro.com/sitemap.xml');
  }
} catch (e) {
  err(`robots.txt read error: ${e.message}`);
}

// 3. Validate SPA app.html
try {
  const idxHtml = fs.readFileSync(spaIndexPath, 'utf8');
  if (/maximum-scale=1|user-scalable=0/i.test(idxHtml)) {
    err('frontend/app.html still blocks viewport zoom');
  }
  if (!/<meta[^>]+name=["']robots["'][^>]+noindex/i.test(idxHtml)) {
    err('frontend/app.html missing noindex meta robots');
  }
} catch (e) {
  err(`frontend/app.html error: ${e.message}`);
}

// 4. Discover HTML files in frontend/public
const allHtmlFiles = fs.readdirSync(pubDir).filter(f => f.endsWith('.html')).sort();
const seoFiles = allHtmlFiles.filter(f => !utilitySet.has(f));
const validPaths = new Set(['/']);
for (const f of allHtmlFiles) {
  if (f !== 'index.html') validPaths.add('/' + f.replace(/\.html$/, ''));
}

// Verify vercel.json redirect targets are valid & non-looping
for (const [src, dest] of redirectSources.entries()) {
  if (dest.startsWith('http')) continue;
  const cleanDest = dest.split('#')[0].split('?')[0] || '/';
  if (!validPaths.has(cleanDest) && !spaRoutes.has(cleanDest)) {
    err(`vercel.json: redirect ${src} -> ${dest} targets non-existent destination`);
  }
  if (redirectSources.has(cleanDest)) {
    err(`vercel.json: redirect chain detected ${src} -> ${cleanDest} -> ${redirectSources.get(cleanDest)}`);
  }
}

// Verify vercel.json X-Robots-Tag: noindex rules do not collide with SEO slugs and still cover SPA routes
if (vercel) {
  const noindexMatchers = [];
  for (const rule of vercel.headers || []) {
    const hasNoindex = (rule.headers || []).some(h => /^x-robots-tag$/i.test(h.key) && /noindex/i.test(h.value));
    if (!hasNoindex || !rule.source) continue;
    const rxStr = '^' + rule.source
      .replace(/\/:[a-zA-Z0-9_]+\*/g, '(?:/.*)?')
      .replace(/\/:[a-zA-Z0-9_]+\+/g, '/.+')
      .replace(/\/:[a-zA-Z0-9_]+/g, '/[^/]+') + '$';
    noindexMatchers.push(new RegExp(rxStr));
  }
  for (const f of seoFiles) {
    const p = f === 'index.html' ? '/' : '/' + f.replace(/\.html$/, '');
    if (noindexMatchers.some(rx => rx.test(p))) {
      err(`vercel.json: X-Robots-Tag noindex rule accidentally matches SEO page ${p}`);
    }
  }
  for (const probe of ['/app', '/app.html', '/login', '/signup', '/try', '/super-admin', '/dashboard', '/job/123', '/customers/42', '/portal/invoices', '/designs', '/designs/design-1', '/designs/design-10']) {
    if (!noindexMatchers.some(rx => rx.test(probe))) {
      err(`vercel.json: X-Robots-Tag noindex rule misses protected/preview route ${probe}`);
    }
  }
  for (const assetProbe of ['/products/dashboard.PNG', '/products/workorders.PNG', '/assets/images/fieldzenpro-logo.png']) {
    if (noindexMatchers.some(rx => rx.test(assetProbe))) {
      err(`vercel.json: X-Robots-Tag noindex rule accidentally blocks static image ${assetProbe}`);
    }
  }
}

const seenTitles = new Map();
const seenDescs = new Map();
const inboundContextual = new Map();
const inboundAll = new Map();
for (const f of seoFiles) {
  const p = f === 'index.html' ? '/' : '/' + f.replace(/\.html$/, '');
  inboundContextual.set(p, new Set());
  inboundAll.set(p, new Set());
}

const similarityDocs = [];

for (const file of allHtmlFiles) {
  const fullPath = path.join(pubDir, file);
  const html = fs.readFileSync(fullPath, 'utf8');
  const isUtil = utilitySet.has(file);
  const slugPath = file === 'index.html' ? '/' : '/' + file.replace(/\.html$/, '');
  const expectedCanonical = 'https://fieldzenpro.com' + slugPath;

  // Encoding / artifact checks
  if (/(ðŸ|â€|âœ|âš|Ã[\x80-\xBF]|Â[\x80-\xBF]|\uFFFD|[\u0080-\u009F])/.test(html)) {
    err(`${file}: mojibake / C1 control byte / replacement character detected`);
  }
  if (/content\s*:\s*["']\?["']/i.test(html)) {
    err(`${file}: CSS content:"?" glyph corruption detected`);
  }
  if (/(?:[a-z]+49\.99|unlimited \$1|\$24\.90|\/\*?\\\/month|\\\+\/user|flat \/month|\$[0-9,.]+[–—-]\$49\.99|\ba transparent tiered pricing|\)\s*for unlimited (?:users|technicians|crew|painters|cleaners|inspectors)|(?:users|\/mo|\/month)\)\d|\)\s*pricing\b|priced at transparent tiered pricing|costs transparent tiered|flat rate —[^.<]{0,90}unlimited|\$49\.80 per technician|Enterprise Tiered plans \(\$49\.99)/i.test(html)) {
    err(`${file}: corrupted price / backreference / bad tier grammar detected`);
  }
  if (/(?:exporthronization|underpricinig|cellar or rural|dispatching dispatchers|\.\s+starting at \$49\.99|\ban \$120\b)/i.test(html)) {
    err(`${file}: editorial typo or broken lowercase splice detected`);
  }
  if (/(?:<td>|<span[^>]*>|<h[23][^>]*>)\s*\?{1,2}(?:\s|<)|\bcycle\s+\?\s+\d+/i.test(html)) {
    err(`${file}: literal '?' icon/checkmark corruption detected`);
  }
  if (/<td[^>]*>[^<]*(?:✅|❌|⚠️)/i.test(html)) {
    err(`${file}: raw status emoji in <td> cell (use HTML entities &#10003;/&#10007;/&#9888;)`);
  }
  const noScriptCss = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  if (/(?:<\/div>>|>>|<<[a-z/])/i.test(noScriptCss)) {
    err(`${file}: broken double bracket ('<<' or '>>') in HTML markup`);
  }
  if (/<meta\s+name=["']keywords["']/i.test(html)) {
    err(`${file}: deprecated <meta name="keywords"> tag present`);
  }
  if (!isUtil) {
    if (!/name=["']twitter:card["']/i.test(html)) err(`${file}: missing twitter:card meta tag`);
    if (!/@media/i.test(html)) err(`${file}: missing responsive @media CSS rules`);
    const bodyForImg = ((noScriptCss.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [])[1] || '')
      .replace(/<nav[\s\S]*?<\/nav>/gi, '')
      .replace(/<footer[\s\S]*?<\/footer>/gi, '');
    if (!/<img\b/i.test(bodyForImg)) err(`${file}: SEO page lacks product/editorial <img> inside body`);
    if (/\$49\.99[^<.]{1,40}\$249\.99[^<.]{0,40}unlimited/i.test(html)) {
      err(`${file}: misleading "$49.99-$249.99 unlimited" phrasing (only $249.99 Enterprise has unlimited users)`);
    }
    if (file !== 'commusoft-alternative.html' && /\bXero\b/i.test(html)) {
      err(`${file}: unsupported Xero integration claim`);
    }
    if (/FieldZenPro[^.<"]{0,80}(?:two-way|bidirectional|2-way)\s+(?:sync|synchronization|integration)[^.<"]{0,40}QuickBooks/i.test(html)) {
      err(`${file}: unsupported two-way QuickBooks sync claim`);
    }
    if (/(?:Every payment|Every invoice|All sync|milestone invoice)\s+(?:syncs?|posts?)\s+(?:to|into)\s+QuickBooks|instant QuickBooks posting|QuickBooks is syncing correctly|0 \(native integration\)/i.test(html)) {
      err(`${file}: inaccurate real-time QuickBooks posting claim`);
    }
    if (/(?:slightly more at 2 users|For under \$100\/month,\s*FieldZenPro|\$49\.99–\$249\.99\/mo — 5 users max)/i.test(html)) {
      err(`${file}: contradictory FieldZenPro pricing copy detected`);
    }
    if (/(?:US-based (?:customer )?support|US-based FSM operations specialists)/i.test(html)) {
      err(`${file}: unverified US-based support team claim`);
    }
    if (/(?:4\.8★|4\.9★|127\+\s*verified|One rate for unlimited technicians, forever|\$24949\.99|90-day money-back|What FieldZenPro Customers Say After)/i.test(html)) {
      err(`${file}: unverified rating, testimonial, or stale pricing copy detected`);
    }
    if (/<footer[\s\S]*?<nav\b/i.test(html) && /(?:^|\s)nav\s*\{[^}]*position:\s*fixed/im.test(html)) {
      err(`${file}: <nav> trapped inside <footer> while nav CSS is position:fixed`);
    }
    if (file !== 'index.html' && /\.nav-links\s*\{\s*display\s*:\s*none\s*;?\s*\}/i.test(html)) {
      err(`${file}: mobile CSS hides entire .nav-links container including Free Trial CTA`);
    }
    if (file !== 'pest-control-software.html' && /epa\.gov\/pesticide-worker-safety/i.test(html)) {
      err(`${file}: wrong-industry EPA pesticide-worker-safety reference link`);
    }
    if ((file === 'septic-service-software.html' || file === 'generator-installation-software.html') && /epa\.gov\/section608/i.test(html)) {
      err(`${file}: wrong-industry EPA Section 608 refrigerant link`);
    }
    if (/SOC\s*2/i.test(html)) {
      err(`${file}: unverified SOC 2 claim`);
    }
    if (/(?:body\s*>\s*){2,}nav\b/.test(html)) {
      err(`${file}: duplicate body > body > nav CSS selector`);
    }
    if (file !== 'index.html' && /\.hero\s*\{[^}]*linear-gradient/i.test(html) && !/\.hero\s+p[^{]*\{[^}]*(?:#fff|rgba\(\s*255)/i.test(html)) {
      err(`${file}: dark .hero lacks explicit high-contrast white .hero p CSS rule`);
    }
    if (!/<nav\b[^>]*>[\s\S]*?fieldzenpro-logo\.png[\s\S]*?<\/nav>/i.test(html)) {
      err(`${file}: header <nav> missing fieldzenpro-logo.png`);
    }
    if (!/<footer[\s>]/i.test(html)) {
      err(`${file}: missing <footer> element`);
    }
    if (file !== 'index.html' && !/"BreadcrumbList"/i.test(html)) {
      err(`${file}: missing BreadcrumbList JSON-LD schema`);
    }
    if (/<p[^>]*>\s*\.\s*<\/p>/i.test(html)) {
      err(`${file}: dangling '.</p>' orphan paragraph`);
    }
    if (/NIST Framework for Resilient Cloud Operations/i.test(html)) {
      err(`${file}: mislabeled NIST citation (use NIST Cybersecurity Framework)`);
    }
    if (/sba\.gov\/counseling\/manage-your-business/i.test(html)) {
      err(`${file}: stale SBA URL path (use /business-guide/manage-your-business/manage-your-finances)`);
    }
    if (/&#9961;/.test(html)) {
      err(`${file}: Shinto shrine emoji &#9961; detected`);
    }
    if (/<span class="icon">\s*⭐\s*<\/span>/i.test(html)) {
      err(`${file}: raw literal star emoji inside .icon (use &#11088;)`);
    }
    if (/Month-to-month[\s\S]{0,120}#dc2626/i.test(html) || /#dc2626[^>]*>&#10007;<\/span>\s*Month-to-month/i.test(html)) {
      err(`${file}: inverted red X styling on Month-to-month row`);
    }
    if (/"@type"\s*:\s*"Article"/i.test(html) && /<meta[^>]+property=["']og:type["'][^>]+content=["']website["']/i.test(html)) {
      err(`${file}: og:type="website" conflicts with Article schema`);
    }
    if (file !== 'index.html') {
      const noCommentsNoScript = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
      const bodySection = (noCommentsNoScript.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [])[1] || '';
      if (/\s--\s/.test(bodySection)) {
        err(`${file}: raw '--' double-hyphen in visible body copy`);
      }
      if (/content\s*:\s*["']->\s*["']/i.test(html)) {
        err(`${file}: raw '->' in CSS pseudo-element content`);
      }
      const noMediaStyle = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/gi) || []).join('\n').replace(/@media[^{]*\{(?:[^{}]*|\{[^{}]*\})*\}/gi, '');
      if (/^\s*table\s*\{[^}]*\bdisplay\s*:\s*block\b/im.test(noMediaStyle)) {
        err(`${file}: unconditional display:block on desktop table outside @media`);
      }
    }
    for (const imgTag of html.matchAll(/<img\b([^>]*)>/gi)) {
      const attrs = imgTag[1];
      const srcM = attrs.match(/src=["']\/products\/([^"']+)["']/i);
      if (srcM) {
        const fname = decodeURIComponent(srcM[1]);
        const expDims = expectedProductDims.get(fname);
        if (expDims) {
          const wM = attrs.match(/\bwidth=["'](\d+)["']/i);
          const hM = attrs.match(/\bheight=["'](\d+)["']/i);
          if (!wM || !hM || +wM[1] !== expDims[0] || +hM[1] !== expDims[1]) {
            err(`${file}: /products/${fname} missing or wrong width/height (got ${wM ? wM[1] : '?'}x${hM ? hM[1] : '?'}, expected ${expDims[0]}x${expDims[1]})`);
          }
        }
        if (/style=["'][^"']*max-width\s*:\s*100%/i.test(attrs) && !/height\s*:\s*auto/i.test(attrs) && !/\.product-showcase\s+img\s*\{[^}]*height\s*:\s*auto/i.test(html)) {
          err(`${file}: /products/${fname} has max-width:100% without height:auto`);
        }
      }
    }
  }
  if (/"cssSelector"\s*:\s*\[[^\]]*"h2"[^\]]*\]/i.test(html) && !/<h2\b/i.test(noScriptCss)) {
    err(`${file}: SpeakableSpecification targets "h2" but document has no <h2>`);
  }
  // Structural container nesting & no editorial H2s stranded outside container or after CTA/Author Bio
  if (!isUtil && file !== 'index.html' && file !== 'blog.html' && file !== 'about.html' && !file.includes('calculator') && file !== 'free-field-service-templates.html') {
    const bodyOnly = ((noScriptCss.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [])[1] || '')
      .replace(/<nav[\s\S]*?<\/nav>/gi, '')
      .replace(/<footer[\s\S]*?<\/footer>/gi, '');
    let wrapDepth = 0;
    for (const tok of bodyOnly.match(/<\/?(?:div|article|main|h2)\b[^>]*>/gi) || []) {
      if (/^<(?:div|article|main)\b/i.test(tok)) wrapDepth++;
      else if (/^<\/(?:div|article|main)>/i.test(tok)) wrapDepth--;
      else if (/^<h2\b/i.test(tok) && wrapDepth <= 0 && !/class="(?:hero|cta-section)"/i.test(bodyOnly.slice(0, bodyOnly.indexOf(tok)))) {
        if (!/<section\b[^>]*>\s*<div class="container"/i.test(bodyOnly)) {
          err(`${file}: <h2> appears outside layout container`);
          break;
        }
      }
    }
    if (wrapDepth !== 0) err(`${file}: unbalanced container tags inside <body> (net depth ${wrapDepth})`);
    if (/<div class="cta-box">[\s\S]*?(?:class="faq-item"|Common Questions)/i.test(bodyOnly)) {
      err(`${file}: FAQ items trapped inside .cta-box`);
    }
    const stripCtaDivs = src => {
      let s = src;
      const openRx = /<div\b[^>]*class=["'][^"']*\bcta-(?:box|section)\b[^"']*["'][^>]*>/i;
      let m;
      while ((m = openRx.exec(s)) !== null) {
        let depth = 0, pos = m.index;
        const tagRx = /<\/?div\b[^>]*>/gi;
        tagRx.lastIndex = pos;
        let tm, end = -1;
        while ((tm = tagRx.exec(s)) !== null) {
          if (/^<div\b/i.test(tm[0])) depth++;
          else depth--;
          if (depth === 0) { end = tm.index + tm[0].length; break; }
        }
        if (end === -1) break;
        s = s.slice(0, m.index) + s.slice(end);
      }
      return s;
    };
    const ctaMatch = bodyOnly.match(/<div\b[^>]*class=["'][^"']*\bcta-(?:box|section)\b[^"']*["'][^>]*>/i);
    if (ctaMatch) {
      const restAfterCta = stripCtaDivs(bodyOnly.slice(bodyOnly.indexOf(ctaMatch[0])));
      if (/<h2\b/i.test(restAfterCta)) {
        err(`${file}: editorial <h2> appears below .cta-box/.cta-section`);
      }
    }
    const relPos = bodyOnly.search(/class="related\b/i);
    if (relPos !== -1) {
      const afterRelNoCta = stripCtaDivs(bodyOnly.slice(relPos));
      if (/<h2\b/i.test(afterRelNoCta)) {
        err(`${file}: editorial <h2> appears below .related section`);
      }
    }
    const normH2s = new Set();
    for (const h2m of bodyOnly.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)) {
      const normH2 = h2m[1].replace(/<[^>]+>/g, '').replace(/&[a-z0-9#]+;/gi, '').replace(/[^a-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (normH2 && normH2s.has(normH2)) err(`${file}: duplicate <h2> heading "${normH2}"`);
      normH2s.add(normH2);
    }
  }

  // Raw Markdown check outside script/style
  const visibleHtml = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  if (/\*\*[^*\n<]{3,60}\*\*/.test(visibleHtml)) {
    err(`${file}: raw Markdown **bold** syntax in HTML`);
  }

  // Table balance, dup rows, post-footer/post-</html>, and section order checks
  const openTables = (html.match(/<table[\s>]/gi) || []).length;
  const closeTables = (html.match(/<\/table>/gi) || []).length;
  if (openTables !== closeTables) {
    err(`${file}: mismatched <table> count (${openTables} open vs ${closeTables} close)`);
  }
  for (const tm of html.matchAll(/<table[\s\S]*?<\/table>/gi)) {
    const trSeen = new Set();
    for (const tr of tm[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
      const normTr = tr[0].replace(/\s+/g, ' ').trim().toLowerCase();
      if (trSeen.has(normTr)) err(`${file}: duplicate row inside <table>`);
      trSeen.add(normTr);
    }
  }
  const lastFooter = html.lastIndexOf('</footer>');
  if (lastFooter !== -1) {
    const postFooter = html.slice(lastFooter + 9).replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<\/?body>/gi, '').replace(/<\/html>/gi, '').trim();
    if (postFooter) err(`${file}: non-script content found below </footer>`);
  }
  if (!/<\/html>\s*$/i.test(html.trimEnd())) {
    err(`${file}: content exists after </html>`);
  }

  // Viewport
  const vp = html.match(/<meta[^>]+name=["']viewport["'][^>]*>/i);
  if (!vp) {
    err(`${file}: missing viewport meta tag`);
  } else if (/maximum-scale=1|user-scalable=0/i.test(vp[0])) {
    err(`${file}: viewport restricts zoom`);
  }

  // Canonical
  const canon = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
  if (!canon) {
    err(`${file}: missing canonical tag`);
  } else if (canon[1] !== expectedCanonical) {
    err(`${file}: canonical mismatch (${canon[1]} != ${expectedCanonical})`);
  }

  // Robots meta
  const robotsMeta = (html.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']+)["']/i) || [])[1] || '';
  if (isUtil) {
    if (!/noindex/i.test(robotsMeta) || !/follow/i.test(robotsMeta) || /nofollow/i.test(robotsMeta)) {
      err(`${file}: utility file must have robots="noindex, follow" (got "${robotsMeta}")`);
    }
  } else {
    if (/noindex/i.test(robotsMeta)) {
      err(`${file}: SEO page unexpectedly has noindex`);
    }
  }

  // JSON-LD validation
  const ldScripts = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (let idx = 0; idx < ldScripts.length; idx++) {
    const rawJson = ldScripts[idx][1].trim();
    if (/aggregateRating/i.test(rawJson)) {
      err(`${file}: unverified aggregateRating in JSON-LD block #${idx + 1}`);
    }
    if (/"price":"49\.99"/.test(rawJson) && /"UnitPriceSpecification","price":"249"/.test(rawJson)) {
      err(`${file}: contradictory Offer ($49.99) vs UnitPriceSpecification ($249) in JSON-LD block #${idx + 1}`);
    }
    if (/twitter\.com\/fieldzenpro|linkedin\.com\/company\/fieldzenpro/i.test(rawJson)) {
      err(`${file}: unverified/dead sameAs social URL in JSON-LD block #${idx + 1}`);
    }
    for (const um of rawJson.matchAll(/https:\/\/fieldzenpro\.com(\/[^"\\]+)/g)) {
      if (redirectSources.has(um[1])) {
        err(`${file}: JSON-LD block #${idx + 1} references 301-redirected URL ${um[0]}`);
      }
    }
    try {
      JSON.parse(rawJson);
    } catch (e) {
      err(`${file}: invalid JSON-LD block #${idx + 1}: ${e.message}`);
    }
  }

  // Check asset references (<img src>, og:image, link[rel=icon])
  const imgSrcs = [...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map(m => m[1]);
  const ogImg = (html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || [])[1];
  const iconHref = (html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i) || [])[1];
  for (const rawAsset of [...imgSrcs, ...(ogImg ? [ogImg] : []), ...(iconHref ? [iconHref] : [])]) {
    let relPath = rawAsset;
    if (relPath.startsWith('https://fieldzenpro.com/')) relPath = relPath.slice('https://fieldzenpro.com'.length);
    if (!relPath.startsWith('/')) continue;
    const diskPath = path.join(pubDir, decodeURIComponent(relPath.slice(1)));
    if (!fs.existsSync(diskPath)) {
      err(`${file}: missing static asset on disk: ${rawAsset}`);
    }
  }

  // Check internal hrefs
  const hrefs = [...html.matchAll(/href=["']([^"']+)["']/gi)].map(m => m[1].trim());
  for (const rawHref of hrefs) {
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('http://') || rawHref.startsWith('https://')) {
      if (/^https?:\/\/app\.fieldzenpro\.com/i.test(rawHref)) {
        err(`${file}: dead subdomain link ${rawHref}`);
      }
      continue;
    }
    if (/\s/.test(rawHref)) {
      err(`${file}: whitespace in href="${rawHref}"`);
      continue;
    }
    if (/\.(png|jpg|jpeg|gif|svg|webp|ico|css|js|json|csv|xml|woff2?)$/i.test(rawHref)) {
      if (rawHref.startsWith('/')) {
        const diskPath = path.join(pubDir, decodeURIComponent(rawHref.slice(1)));
        if (!fs.existsSync(diskPath)) err(`${file}: missing linked file ${rawHref}`);
      }
      continue;
    }
    if (!rawHref.startsWith('/')) {
      err(`${file}: relative article link without leading '/': href="${rawHref}"`);
      continue;
    }
    const clean = rawHref.split('#')[0].split('?')[0];
    if (clean.endsWith('.html')) {
      err(`${file}: internal link uses .html suffix: ${rawHref}`);
      continue;
    }
    if (clean.length > 1 && clean.endsWith('/')) {
      err(`${file}: internal link has trailing slash: ${rawHref}`);
      continue;
    }
    if (redirectSources.has(clean)) {
      err(`${file}: internal link points to 301-redirected slug: ${clean} -> ${redirectSources.get(clean)}`);
      continue;
    }
    if (!validPaths.has(clean) && !spaRoutes.has(clean)) {
      err(`${file}: broken internal link: ${rawHref}`);
      continue;
    }
    if (!isUtil && inboundAll.has(clean) && clean !== slugPath) {
      inboundAll.get(clean).add(slugPath);
      if (file !== 'blog.html') inboundContextual.get(clean).add(slugPath);
    }
  }

  // Related box self/dup/truncation check
  const relMatch = html.match(/<(div|section) class="related[^"]*"[^>]*>([\s\S]*?)<\/\1>/i);
  if (relMatch) {
    const seenRel = new Set();
    for (const m of relMatch[2].matchAll(/href=["']([^"']+)["']/gi)) {
      const tgt = m[1].split('#')[0].split('?')[0];
      if (tgt === slugPath) err(`${file}: self-link inside .related block (${tgt})`);
      if (seenRel.has(tgt)) err(`${file}: duplicate link inside .related block (${tgt})`);
      seenRel.add(tgt);
    }
    if (/<li[^>]*>\s*[^<\s][^<]{2,}<\/li>/i.test(relMatch[2])) {
      err(`${file}: unlinked plain-text <li> inside .related block`);
    }
    if (/>\s*[^<]*(?:\bPermit|\bChemical|\bPhoto|\bThe Complete|\bThe Complete 2026|\bDigital Work|\bComplete FSM|&amp;\s*AHJ|&amp;\s*CPE|\bThe Honest Cost)\s*<\/a>/i.test(relMatch[2])) {
      err(`${file}: truncated .related link anchor text`);
    }
  }

  if (isUtil) {
    if (/<footer[\s\S]*?<nav\b/i.test(html) && /(?:^|\s)nav\s*\{[^}]*position:\s*fixed/im.test(html)) {
      err(`${file}: utility page <nav> inside <footer> overlapped by fixed nav CSS`);
    }
    if (/property=["']og:description["']\s+content=["']\s*["']|name=["']twitter:description["']\s+content=["']\s*["']/i.test(html)) {
      err(`${file}: empty og:description or twitter:description on utility page`);
    }
    if (/SOC\s*2/i.test(html)) {
      err(`${file}: unverified SOC 2 claim on utility page`);
    }
    continue;
  }

  // SEO page title / description / H1 / word count / TTR checks
  const rawTitle = ((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
  const title = decodeEntities(rawTitle);
  if (!title) err(`${file}: missing <title>`);
  else {
    if (rawTitle.length > 60) err(`${file}: raw <title> length ${rawTitle.length} > 60 (${rawTitle})`);
    if (title.length < 30 || title.length > 60) err(`${file}: title length ${title.length} outside 30-60 (${title})`);
    if (seenTitles.has(title)) err(`${file}: duplicate title with ${seenTitles.get(title)}`);
    seenTitles.set(title, file);
  }

  const rawDesc = ((html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i) || [])[1] || '').trim();
  const desc = decodeEntities(rawDesc);
  if (!desc) err(`${file}: missing meta description`);
  else {
    if (desc.length < 130 || desc.length > 158) err(`${file}: meta description length ${desc.length} outside 130-158`);
    if (seenDescs.has(desc)) err(`${file}: duplicate description with ${seenDescs.get(desc)}`);
    seenDescs.set(desc, file);
  }

  const h1 = ((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '').replace(/<[^>]+>/g, '').trim();
  if (!h1) err(`${file}: missing <h1>`);

  const plain = stripText(html);
  const words = tokenize(plain);
  const minWords = (file === 'index.html' || file.includes('calculator') || file === 'about.html' || file === 'blog.html') ? 600 : 950;
  if (words.length < minWords) {
    err(`${file}: word count ${words.length} < ${minWords}`);
  }

  if (file !== 'blog.html' && file !== 'index.html' && !file.includes('calculator') && file !== 'free-field-service-templates.html') {
    const ttr = new Set(words).size / words.length;
    if (ttr < 0.20) {
      warn(`${file}: low lexical diversity TTR=${ttr.toFixed(3)} (${words.length} words)`);
    }
  }

  const artModMatch = html.match(/"@type"\s*:\s*"Article"[\s\S]*?"dateModified"\s*:\s*"(\d{4}-\d{2}-\d{2})"/i);
  similarityDocs.push({ file, slugPath, grams: sixGrams(words), artDateModified: artModMatch ? artModMatch[1] : null });
}

// 5. Cross-page 6-gram similarity matrix (< 12%)
for (let i = 0; i < similarityDocs.length; i++) {
  for (let j = i + 1; j < similarityDocs.length; j++) {
    const a = similarityDocs[i].grams;
    const b = similarityDocs[j].grams;
    if (!a.size || !b.size) continue;
    let inter = 0;
    const [small, large] = a.size < b.size ? [a, b] : [b, a];
    for (const g of small) if (large.has(g)) inter++;
    const jacc = inter / (a.size + b.size - inter);
    if (jacc >= 0.12) {
      err(`High 6-gram similarity ${(jacc * 100).toFixed(1)}% between ${similarityDocs[i].file} & ${similarityDocs[j].file}`);
    }
  }
}

// 6. Orphan & inbound link checks
for (const [slug, set] of inboundAll.entries()) {
  if (slug === '/') continue;
  if (set.size === 0) err(`Orphan page (0 inbound links): ${slug}`);
  const ctxSet = inboundContextual.get(slug);
  if (slug !== '/blog' && (!ctxSet || ctxSet.size < 3)) {
    err(`Low contextual inbound links (<3 excluding /blog): ${slug} has ${ctxSet ? ctxSet.size : 0}`);
  }
}

// 7. Validate sitemap.xml matches the exact 71 indexable URLs & has varied lastmod dates
try {
  const sm = fs.readFileSync(sitemapPath, 'utf8');
  if (/<changefreq>|<priority>/i.test(sm)) err('sitemap.xml should omit ignored <changefreq>/<priority> tags');
  const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/gi)].map(m => m[1].trim());
  const lastmods = [...sm.matchAll(/<lastmod>([^<]+)<\/lastmod>/gi)].map(m => m[1].trim());
  const expectedUrls = new Set(seoFiles.map(f => 'https://fieldzenpro.com' + (f === 'index.html' ? '/' : '/' + f.replace(/\.html$/, ''))));

  if (locs.length !== expectedUrls.size) {
    err(`sitemap.xml URL count ${locs.length} != expected ${expectedUrls.size}`);
  }
  const seenLocs = new Set();
  for (const loc of locs) {
    if (seenLocs.has(loc)) err(`sitemap.xml duplicate URL: ${loc}`);
    seenLocs.add(loc);
    if (!expectedUrls.has(loc)) err(`sitemap.xml unexpected/non-indexable URL: ${loc}`);
  }
  for (const exp of expectedUrls) {
    if (!seenLocs.has(exp)) err(`sitemap.xml missing indexable URL: ${exp}`);
  }
  const distinctDates = new Set(lastmods);
  if (distinctDates.size < 10) {
    err(`sitemap.xml <lastmod> dates too uniform: only ${distinctDates.size} distinct dates`);
  }
  const sitemapDateMap = new Map();
  for (let i = 0; i < Math.min(locs.length, lastmods.length); i++) {
    sitemapDateMap.set(locs[i], lastmods[i]);
  }
  for (const doc of similarityDocs) {
    if (doc.file === 'index.html' || !doc.artDateModified) continue;
    const url = 'https://fieldzenpro.com' + doc.slugPath;
    const smDate = sitemapDateMap.get(url);
    if (smDate && smDate !== doc.artDateModified) {
      err(`${doc.file}: Article.dateModified (${doc.artDateModified}) != sitemap.xml <lastmod> (${smDate})`);
    }
  }
} catch (e) {
  err(`sitemap.xml error: ${e.message}`);
}

console.log(`=== FieldZenPro Strict SEO QA Linter ===`);
console.log(`Checked ${allHtmlFiles.length} HTML files (${seoFiles.length} SEO, ${utilitySet.size} noindex utilities).`);

// 8. Validate /designs preview prototypes (11 noindex files)
const designsDir = path.join(pubDir, 'designs');
if (fs.existsSync(designsDir)) {
  const designFiles = fs.readdirSync(designsDir).filter(f => f.endsWith('.html')).sort();
  if (designFiles.length < 11) {
    err(`designs/: expected 11 HTML files (index + design-1..10), found ${designFiles.length}`);
  }
  const designPaths = new Set(['/designs', ...designFiles.map(f => f === 'index.html' ? '/designs' : '/designs/' + f.replace(/\.html$/, ''))]);
  for (const df of designFiles) {
    const dHtml = fs.readFileSync(path.join(designsDir, df), 'utf8');
    if (!/<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex[^"']*nofollow/i.test(dHtml)) {
      err(`designs/${df}: missing robots="noindex, nofollow" meta tag`);
    }
    if (/background-clip\s*:\s*text/i.test(dHtml)) {
      err(`designs/${df}: banned gradient background-clip:text CSS`);
    }
    if (/(?:TechServe|RapidFix|EliteOps|ProFacility|ServicePro\+|FieldForce)/i.test(dHtml)) {
      err(`designs/${df}: banned placeholder company name detected`);
    }
    if (/(?:ðŸ|â€|âœ|âš|\uFFFD)/.test(dHtml)) {
      err(`designs/${df}: mojibake / replacement char detected`);
    }
    if (/[\u{1F300}-\u{1FAFF}]/u.test(dHtml.replace(/<script[\s\S]*?<\/script>/gi, ''))) {
      err(`designs/${df}: emoji character detected outside script (use inline SVG icons only)`);
    }
    for (const sm of dHtml.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)) {
      if (!sm[1].trim()) continue;
      try {
        new Function(sm[1]);
      } catch (e) {
        err(`designs/${df}: inline <script> syntax error: ${e.message}`);
      }
    }
    for (const hm of dHtml.matchAll(/href=["']([^"']+)["']/gi)) {
      const h = hm[1].trim();
      if (!h || h.startsWith('#') || h.startsWith('mailto:') || h.startsWith('http://') || h.startsWith('https://')) continue;
      if (/\.(png|jpg|jpeg|svg|css|js|ico)$/i.test(h)) {
        const disk = path.join(pubDir, decodeURIComponent(h.replace(/^\//, '')));
        if (!fs.existsSync(disk)) err(`designs/${df}: missing static asset ${h}`);
        continue;
      }
      const clean = h.split('#')[0].split('?')[0];
      if (!validPaths.has(clean) && !spaRoutes.has(clean) && !designPaths.has(clean)) {
        err(`designs/${df}: broken internal link ${h}`);
      }
    }
  }
  console.log(`Checked ${designFiles.length} light-theme prototype files in frontend/public/designs/.`);
}
if (warnings.length) {
  console.log(`\nWarnings (${warnings.length}):`);
  warnings.forEach(w => console.log('  [WARN] ' + w));
}
if (errors.length) {
  console.error(`\nERRORS (${errors.length}):`);
  errors.forEach(e => console.error('  [ERR] ' + e));
  process.exit(1);
}
console.log(`\nPASS: 0 errors! All SEO, technical, canonical, link-graph, similarity, and sitemap checks passed.`);
