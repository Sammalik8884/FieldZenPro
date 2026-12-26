'use strict';
require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT_DIR = path.join(__dirname, '..');
const OUTPUT_DIR = path.join(ROOT_DIR, 'output');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const PORT = Number(process.env.DASHBOARD_PORT || 4789);

let activeJob = null;
let lastJobLog = 'Ready. Click any agent button above to run live.';

function readJsonSafe(dir, name, fallback = []) {
  const p = path.join(dir, name);
  if (!fs.existsSync(p)) return fallback;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { if (raw.length < 64000) raw += c; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

function runAgentChild(label, scriptName, args = []) {
  if (activeJob) return { started: false, error: `Already running: ${activeJob}` };
  activeJob = label;
  lastJobLog = `[RUNNING] ${label}\n> node src/${scriptName} ${args.join(' ')}\n`;

  const child = spawn(process.execPath, [path.join(__dirname, scriptName), ...args], {
    cwd: ROOT_DIR,
    env: process.env
  });

  child.stdout.on('data', (d) => { lastJobLog += d.toString(); });
  child.stderr.on('data', (d) => { lastJobLog += d.toString(); });
  child.on('close', (code) => {
    lastJobLog += `\n[FINISHED] ${label} (exit code ${code})`;
    activeJob = null;
  });

  return { started: true };
}

const server = http.createServer(async (req, res) => {
  if (req.url === '/api/data' && req.method === 'GET') {
    const state = readJsonSafe(DATA_DIR, 'campaign_state.json', { leads: {}, dailySent: {} });
    const todayKey = new Date().toISOString().slice(0, 10);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      leads: readJsonSafe(OUTPUT_DIR, 'us_field_service_leads.json'),
      social: readJsonSafe(OUTPUT_DIR, 'competitor_pain_leads.json'),
      previews: readJsonSafe(OUTPUT_DIR, 'outbox_previews.json'),
      alerts: readJsonSafe(OUTPUT_DIR, 'replied_alerts.json'),
      smtpConfigured: Boolean(process.env.SMTP_USER && process.env.SMTP_PASS),
      scaleApiConfigured: Boolean(process.env.SERPER_API_KEYS || process.env.SERPER_API_KEY || process.env.GOOGLE_PLACES_API_KEY || process.env.OUTSCRAPER_API_KEY || process.env.YELP_API_KEY),
      sentToday: Number((state.dailySent || {})[todayKey] || 0),
      dailyCap: Number(process.env.MAX_DAILY_EMAILS || 35),
      activeJob,
      lastJobLog
    }));
    return;
  }

  if (req.url === '/api/run' && req.method === 'POST') {
    const body = await readBody(req);
    let out = { started: false, error: 'Unknown action' };
    if (body.action === 'agent1') {
      const args = [];
      if (body.product) args.push('--product', String(body.product));
      if (body.city) args.push('--city', String(body.city));
      if (body.trade) args.push('--trade', String(body.trade));
      if (body.limit) args.push('--limit', String(Number(body.limit) || 60));
      out = runAgentChild(`Agent 1 (Lead Finder · ${(body.product || 'fzp').toUpperCase()})`, 'agent1-lead-finder.js', args);
    } else if (body.action === 'agent2') {
      out = runAgentChild('Agent 2 (Competitor Complaint Scout)', 'agent2-social-pain-scout.js');
    } else if (body.action === 'agent3_preview') {
      const p = String(body.product || 'fzp');
      out = runAgentChild(`Agent 3 (Dry-Run Preview · ${p.toUpperCase()})`, 'agent3-email-sequencer.js', ['--dry-run', '--product', p]);
    } else if (body.action === 'agent3_live') {
      const p = String(body.product || 'fzp');
      out = runAgentChild(`Agent 3 (Daily Send · ${p.toUpperCase()})`, 'agent3-email-sequencer.js', ['--product', p]);
    } else if (body.action === 'validate_emails') {
      out = runAgentChild('Multi-Layer Email Validator (DNS MX + SPF + DMARC)', 'emailValidator.js');
    } else if (body.action === 'agent3_replies') {
      out = runAgentChild('Agent 3 (IMAP Reply Check)', 'agent3-email-sequencer.js', ['--check-replies']);
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(out));
    return;
  }

  if (req.url === '/api/mark-social' && req.method === 'POST') {
    const body = await readBody(req);
    const list = readJsonSafe(OUTPUT_DIR, 'competitor_pain_leads.json');
    const found = list.find(x => x.threadUrl === body.threadUrl);
    if (found) {
      found.status = body.status || 'Sent Personal DM';
      fs.writeFileSync(path.join(OUTPUT_DIR, 'competitor_pain_leads.json'), JSON.stringify(list, null, 2), 'utf8');
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<title>FieldZenPro — 3-Agent Outbound Growth Command Center</title>
<style>
  body { font-family: Inter, system-ui, sans-serif; margin: 0; background: #F8FAFC; color: #0F172A; }
  header { background: #1E3A8A; color: #FFF; padding: 16px 24px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
  .pill { font-size: 12px; font-weight: 800; padding: 5px 10px; border-radius: 999px; background: rgba(255,255,255,0.16); }
  .wrap { max-width: 1340px; margin: 20px auto; padding: 0 18px; }
  .toolbar { background: #FFF; border: 1.5px solid #CBD5E1; border-radius: 14px; padding: 14px 16px; margin-bottom: 16px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .toolbar input { height: 36px; border: 1px solid #CBD5E1; border-radius: 8px; padding: 0 10px; font-size: 13px; }
  button { height: 38px; border-radius: 9px; border: 1px solid #1E3A8A; background: #1E3A8A; color: #FFF; font-weight: 800; font-size: 13px; padding: 0 14px; cursor: pointer; }
  button.orange { background: #EA580C; border-color: #EA580C; }
  button.green { background: #15803D; border-color: #15803D; }
  button.ghost { background: #EFF6FF; color: #1E3A8A; border-color: #BFDBFE; }
  button:disabled { opacity: 0.55; cursor: not-allowed; }
  .logbox { background: #0F172A; color: #E2E8F0; border-radius: 12px; padding: 12px 14px; font-family: Consolas, monospace; font-size: 12px; max-height: 170px; overflow-y: auto; white-space: pre-wrap; margin-bottom: 18px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 18px; }
  .card { background: #FFF; border: 1px solid #CBD5E1; border-radius: 14px; padding: 14px 16px; }
  .card h3 { margin: 0; font-size: 11.5px; text-transform: uppercase; color: #475569; letter-spacing: 0.04em; }
  .card p { margin: 6px 0 0; font-size: 26px; font-weight: 800; color: #0F172A; }
  .sec { background: #FFF; border: 1px solid #CBD5E1; border-radius: 14px; padding: 16px 18px; margin-bottom: 20px; overflow-x: auto; }
  .sec h2 { margin: 0 0 12px; font-size: 17px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #E2E8F0; vertical-align: top; }
  th { background: #F1F5F9; font-weight: 800; white-space: nowrap; }
  a { color: #1E3A8A; font-weight: 700; }
  .alert { background: #FFF7ED; border: 2px solid #F97316; border-radius: 12px; padding: 14px; margin-bottom: 14px; }
  pre { white-space: pre-wrap; background: #F8FAFC; border: 1px solid #E2E8F0; padding: 9px; border-radius: 8px; font-size: 12px; margin: 0 0 6px; max-width: 440px; }
</style>
</head>
<body>
<header>
  <div>
    <strong style="font-size:19px;">FieldZenPro Growth Agents Command Center</strong>
    <div style="font-size:12.5px;opacity:0.9;">Agent 1 (US SMB Lead Vault) &middot; Agent 2 (Competitor Churn Manual DMs) &middot; Agent 3 (Magic-Link Sequencer &amp; Reply Monitor)</div>
  </div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;">
    <span class="pill" id="pSmtp">SMTP: Checking...</span>
    <span class="pill" id="pScale">US Search API: Checking...</span>
    <span class="pill" id="pSent">Sent Today: 0/35</span>
  </div>
</header>
<div class="wrap">
  <div class="toolbar">
    <select id="inProduct" style="height:36px;border:1.5px solid #1E3A8A;border-radius:8px;padding:0 10px;font-size:13px;font-weight:800;color:#1E3A8A;background:#EFF6FF;">
      <option value="fzp">Product 1: FieldZenPro FSM ($29.99-$199.99)</option>
      <option value="erp">Product 2: FzpERP ($249-$1,199)</option>
      <option value="hrm">Product 3: Enterprise HRM ($119-$699)</option>
    </select>
    <input id="inCity" placeholder="Optional City (e.g. Dallas, TX)" style="width:175px;" />
    <input id="inTrade" placeholder="Optional Trade / ICP" style="width:165px;" />
    <input id="inLimit" type="number" value="50" min="5" max="300" style="width:72px;" title="Max sites to crawl this batch" />
    <button onclick="trigger('agent1')">1. Run Agent 1 (Find US Leads)</button>
    <button class="ghost" onclick="trigger('validate_emails')">Validate All Emails</button>
    <button class="ghost" onclick="trigger('agent2')">2. Run Agent 2 (Scan Reddit)</button>
    <button class="ghost" onclick="trigger('agent3_preview')">3. Preview Emails (Dry-Run)</button>
    <button class="orange" onclick="trigger('agent3_live')">Send Today's Batch</button>
    <button class="green" onclick="trigger('agent3_replies')">Check Replies Now</button>
  </div>

  <div class="logbox" id="logBox">Loading...</div>
  <div id="alertsBox"></div>

  <div class="cards">
    <div class="card"><h3>Agent 1 US SMB Lead Vault</h3><p id="cLeads">0</p></div>
    <div class="card"><h3>Bounce-Safe Emails Ready</h3><p id="cBounceSafe" style="color:#15803D;">0</p></div>
    <div class="card"><h3>Agent 2 Social Pain Leads</h3><p id="cSocial">0</p></div>
    <div class="card"><h3>Agent 3 Email Previews</h3><p id="cPreviews">0</p></div>
    <div class="card"><h3>Replies Needing Personal Action</h3><p id="cAlerts" style="color:#EA580C;">0</p></div>
  </div>

  <div class="sec">
    <h2>Agent 1: Extracted US SMB Leads &amp; Personalized Magic Links (Newest First)</h2>
    <table id="tLeads"><thead><tr><th>Company</th><th>Phone &amp; Email</th><th>Location &amp; Trade</th><th>Source</th><th>Personalized Magic Link</th></tr></thead><tbody></tbody></table>
  </div>

  <div class="sec">
    <h2>Agent 2: Competitor Complaints (Copy Personal Message &amp; Send Manually)</h2>
    <table id="tSocial"><thead><tr><th>Score &amp; Competitor</th><th>Author &amp; Thread</th><th>Complaint</th><th>Personal DM Draft</th></tr></thead><tbody></tbody></table>
  </div>
</div>
<script>
let socialCache = [];
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}

async function trigger(action) {
  const payload = {
    action,
    product: document.getElementById('inProduct').value,
    city: document.getElementById('inCity').value.trim(),
    trade: document.getElementById('inTrade').value.trim(),
    limit: document.getElementById('inLimit').value
  };
  await fetch('/api/run', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload) });
  load();
}

async function copyDm(idx) {
  const item = socialCache[idx];
  if (!item) return;
  await navigator.clipboard.writeText(item.personalOutreachDraft);
  await fetch('/api/mark-social', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ threadUrl: item.threadUrl, status: 'Copied / Sent DM' }) });
  load();
}

async function load() {
  const d = await (await fetch('/api/data')).json();
  document.getElementById('cLeads').textContent = d.leads.length;
  document.getElementById('cBounceSafe').textContent = d.leads.filter(l => l.bounceSafe && l.email).length;
  document.getElementById('cSocial').textContent = d.social.length;
  document.getElementById('cPreviews').textContent = d.previews.length;
  document.getElementById('cAlerts').textContent = d.alerts.length;
  document.getElementById('pSmtp').textContent = d.smtpConfigured ? 'SMTP: LIVE READY' : 'SMTP: DRY-RUN (Set .env)';
  document.getElementById('pScale').textContent = d.scaleApiConfigured ? 'US Maps API: ACTIVE' : 'US Directories: OSM + Nominatim + OpenData';
  document.getElementById('pSent').textContent = 'Sent Today: ' + d.sentToday + '/' + d.dailyCap;
  document.getElementById('logBox').textContent = d.lastJobLog || '';
  document.querySelectorAll('.toolbar button').forEach(b => b.disabled = Boolean(d.activeJob));

  const ab = document.getElementById('alertsBox');
  ab.innerHTML = '';
  d.alerts.forEach(a => {
    const div = document.createElement('div');
    div.className = 'alert';
    div.innerHTML = '<strong>REPLY ALERT — ' + esc(a.companyName) + ' (' + esc(a.fromEmail) + ')</strong><br/>' + esc(a.snippet);
    ab.appendChild(div);
  });

  const tb1 = document.querySelector('#tLeads tbody');
  tb1.innerHTML = '';
  d.leads.slice(0, 140).forEach(l => {
    const tr = document.createElement('tr');
    const emailHtml = (l.bounceSafe && l.email)
      ? '<strong style="color:#15803D;">' + esc(l.email) + '</strong> <small>[' + esc(l.emailTier) + ' ' + esc(l.emailScore) + '/100 &middot; ' + esc(l.mailProvider) + ' &middot; BOUNCE-SAFE]</small>'
      : '<small style="color:#9A3412;">Web Form / Phone Only (' + esc(l.mailProvider || 'Hold Cold Email') + ')</small>';
    tr.innerHTML = '<td><strong>' + esc(l.companyName) + '</strong>' + (l.currentSoftware ? '<br/><small style="color:#B45309;">Uses: ' + esc(l.currentSoftware) + '</small>' : '') + '</td><td>' + esc(l.phone) + '<br/>' + emailHtml + '</td><td>' + esc([l.city, l.state].filter(Boolean).join(', ')) + '<br/><small>' + esc(l.trade) + '</small></td><td><small>' + esc(l.source) + '</small></td><td><a href="' + esc(l.magicLink) + '" target="_blank">Open Personalized Link &rarr;</a></td>';
    tb1.appendChild(tr);
  });

  socialCache = d.social.slice(0, 40);
  const tb2 = document.querySelector('#tSocial tbody');
  tb2.innerHTML = '';
  socialCache.forEach((s, idx) => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td><strong>' + esc(s.intentScore) + '/100</strong><br/>' + esc(s.competitor) + '<br/><small>' + esc(s.status) + '</small></td><td><a href="' + esc(s.threadUrl) + '" target="_blank">' + esc(s.community) + '</a><br/>Author: ' + esc(s.author) + '</td><td>' + esc(s.complaintSnippet) + '</td><td><pre>' + esc(s.personalOutreachDraft) + '</pre><button class="ghost" style="height:30px;font-size:12px;" onclick="copyDm(' + idx + ')">Copy DM &amp; Mark Sent</button></td>';
    tb2.appendChild(tr);
  });
}

load();
setInterval(load, 3500);
</script>
</body>
</html>`);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`FieldZenPro Growth Command Center live at http://localhost:${PORT}`);
});
