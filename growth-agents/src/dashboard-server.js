'use strict';
require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');
const PORT = Number(process.env.DASHBOARD_PORT || 4789);

function readJsonSafe(name) {
  const p = path.join(OUTPUT_DIR, name);
  if (!fs.existsSync(p)) return [];
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return []; }
}

const server = http.createServer((req, res) => {
  if (req.url === '/api/data') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      leads: readJsonSafe('us_field_service_leads.json'),
      social: readJsonSafe('competitor_pain_leads.json'),
      previews: readJsonSafe('outbox_previews.json'),
      alerts: readJsonSafe('replied_alerts.json')
    }));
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
  header { background: #1E3A8A; color: #FFF; padding: 18px 28px; display: flex; justify-content: space-between; align-items: center; }
  .wrap { max-width: 1280px; margin: 24px auto; padding: 0 20px; }
  .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 20px; }
  .card { background: #FFF; border: 1px solid #CBD5E1; border-radius: 14px; padding: 16px; }
  .card h3 { margin: 0; font-size: 12px; text-transform: uppercase; color: #475569; }
  .card p { margin: 6px 0 0; font-size: 28px; font-weight: 800; color: #0F172A; }
  .sec { background: #FFF; border: 1px solid #CBD5E1; border-radius: 14px; padding: 18px; margin-bottom: 22px; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  th, td { text-align: left; padding: 10px; border-bottom: 1px solid #E2E8F0; vertical-align: top; }
  th { background: #F1F5F9; font-weight: 800; }
  a { color: #1E3A8A; font-weight: 700; }
  .alert { background: #FFF7ED; border: 2px solid #F97316; border-radius: 12px; padding: 14px; margin-bottom: 14px; }
  pre { white-space: pre-wrap; background: #F8FAFC; border: 1px solid #E2E8F0; padding: 10px; border-radius: 8px; font-size: 12px; margin: 0; }
</style>
</head>
<body>
<header>
  <div>
    <strong style="font-size:20px;">FieldZenPro Growth Agents HQ</strong>
    <div style="font-size:13px;opacity:0.85;">Agent 1 (US SMB Leads) &middot; Agent 2 (Competitor Churn Manual DMs) &middot; Agent 3 (Magic-Link Sequencer &amp; Reply Alerts)</div>
  </div>
</header>
<div class="wrap">
  <div id="alertsBox"></div>
  <div class="cards">
    <div class="card"><h3>Agent 1 US SMB Leads</h3><p id="cLeads">0</p></div>
    <div class="card"><h3>Agent 2 Social Pain Leads</h3><p id="cSocial">0</p></div>
    <div class="card"><h3>Agent 3 Queued Magic Emails</h3><p id="cPreviews">0</p></div>
    <div class="card"><h3>Replies Needing Personal Action</h3><p id="cAlerts" style="color:#EA580C;">0</p></div>
  </div>

  <div class="sec">
    <h2>Agent 1: Extracted US SMB Leads &amp; Personalized Magic Links</h2>
    <table id="tLeads"><thead><tr><th>Company</th><th>Phone &amp; Email</th><th>Location &amp; Trade</th><th>Personalized Magic Link</th></tr></thead><tbody></tbody></table>
  </div>

  <div class="sec">
    <h2>Agent 2: Competitor Complaints (Copy Personal Message &amp; Send Manually)</h2>
    <table id="tSocial"><thead><tr><th>Score &amp; Competitor</th><th>Author &amp; Thread</th><th>Complaint</th><th>Personal DM Draft</th></tr></thead><tbody></tbody></table>
  </div>
</div>
<script>
fetch('/api/data').then(r => r.json()).then(d => {
  document.getElementById('cLeads').textContent = d.leads.length;
  document.getElementById('cSocial').textContent = d.social.length;
  document.getElementById('cPreviews').textContent = d.previews.length;
  document.getElementById('cAlerts').textContent = d.alerts.length;

  const ab = document.getElementById('alertsBox');
  d.alerts.forEach(a => {
    const div = document.createElement('div');
    div.className = 'alert';
    div.innerHTML = '<strong>REPLY ALERT — ' + a.companyName + ' (' + a.fromEmail + ')</strong><br/>' + a.snippet;
    ab.appendChild(div);
  });

  const tb1 = document.querySelector('#tLeads tbody');
  d.leads.forEach(l => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td><strong>' + l.companyName + '</strong></td><td>' + (l.phone || '') + '<br/>' + (l.email || '') + ' <small>(' + l.emailStatus + ')</small></td><td>' + [l.city, l.state].filter(Boolean).join(', ') + '<br/><small>' + l.trade + '</small></td><td><a href="' + l.magicLink + '" target="_blank">Open Personalized Link &rarr;</a></td>';
    tb1.appendChild(tr);
  });

  const tb2 = document.querySelector('#tSocial tbody');
  d.social.slice(0, 25).forEach(s => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td><strong>' + s.intentScore + '/100</strong><br/>' + s.competitor + '<br/><small>' + s.painCategory + '</small></td><td><a href="' + s.threadUrl + '" target="_blank">' + s.community + '</a><br/>Author: ' + s.author + '</td><td>' + s.complaintSnippet + '</td><td><pre>' + s.personalOutreachDraft + '</pre></td>';
    tb2.appendChild(tr);
  });
});
</script>
</body>
</html>`);
});

server.listen(PORT, () => {
  console.log(`FieldZenPro Growth Command Center live at http://localhost:${PORT}`);
});
