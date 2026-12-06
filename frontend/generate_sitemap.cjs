const fs = require('fs');
const path = require('path');

const publicDir = path.join(__dirname, 'public');
const domain = 'https://fieldzenpro.com';
const exclude = new Set([
  'index.html',
  'privacy.html',
  'terms.html',
  'security.html',
  'gdpr.html',
  'careers.html',
  'changelog.html',
  'roadmap.html'
]);

const htmlFiles = fs.readdirSync(publicDir)
  .filter(f => f.endsWith('.html') && !exclude.has(f))
  .sort((a, b) => (a === 'landing.html' ? -1 : b === 'landing.html' ? 1 : a.localeCompare(b)));

const urls = htmlFiles.map(file => {
  const fullPath = path.join(publicDir, file);
  const content = fs.readFileSync(fullPath, 'utf8');
  const dm = (content.match(/"dateModified"\s*:\s*"(202\d-\d{2}-\d{2})"/) || [])[1];
  const statDate = fs.statSync(fullPath).mtime.toISOString().split('T')[0];
  const lastmod = dm || statDate;
  const slug = file === 'landing.html' ? '/' : '/' + file.replace(/\.html$/, '');
  return { loc: domain + slug, lastmod };
});

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
  </url>`).join('\n')}
</urlset>
`;

fs.writeFileSync(path.join(publicDir, 'sitemap.xml'), xml, 'utf8');
console.log(`Generated sitemap.xml with ${urls.length} indexable URLs.`);
