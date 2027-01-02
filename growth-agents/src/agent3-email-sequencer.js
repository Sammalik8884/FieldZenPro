'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const nodemailer = require('nodemailer');
const { ImapFlow } = require('imapflow');
const { generateMagicLink } = require('./magicLink');
const { extractCleanFirstName, cleanCompanyShortName } = require('./prepare-instantly-waves');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');
const DATA_DIR = path.join(__dirname, '..', 'data');
const LEADS_XLSX = path.join(OUTPUT_DIR, 'us_field_service_leads.xlsx');
const CLEANED_MASTER_CSV = path.join(OUTPUT_DIR, 'FZP_All_Cleaned_Master_Instantly.csv');
const WAVE_CSVS = {
  '1': path.join(OUTPUT_DIR, 'FZP_Wave1_Top2000_Instantly.csv'),
  '2': path.join(OUTPUT_DIR, 'FZP_Wave2_Core8500_Instantly.csv'),
  '3': path.join(OUTPUT_DIR, 'FZP_Wave3_Remaining_Instantly.csv'),
  all: CLEANED_MASTER_CSV
};
const STATE_FILE = path.join(DATA_DIR, 'campaign_state.json');
const SUPPRESSION_FILE = path.join(DATA_DIR, 'suppression_list.json');
const PREVIEWS_FILE = path.join(OUTPUT_DIR, 'outbox_previews.json');
const ALERTS_FILE = path.join(OUTPUT_DIR, 'replied_alerts.json');

function pickVariant(seedStr, options) {
  let h = 0;
  const s = String(seedStr || '');
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return options[Math.abs(h) % options.length];
}

// Multi-Inbox Google Workspace Pool Loader (INBOX_1_EMAIL..INBOX_20_EMAIL or single SMTP_USER fallback)
function loadConfiguredInboxes() {
  const pool = [];
  const defaultName = process.env.SENDER_FROM_NAME || 'Usama Malik';
  const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpSecure = String(process.env.SMTP_SECURE || 'true') === 'true';
  const imapHost = process.env.IMAP_HOST || 'imap.gmail.com';
  const imapPort = Number(process.env.IMAP_PORT || 993);

  for (let i = 1; i <= 20; i++) {
    const email = (process.env[`INBOX_${i}_EMAIL`] || '').trim();
    const pass = (process.env[`INBOX_${i}_PASS`] || '').trim().replace(/\s+/g, '');
    const fromName = (process.env[`INBOX_${i}_NAME`] || defaultName).trim();
    if (email && pass) {
      pool.push({
        id: `inbox_${i}`,
        email: email.toLowerCase(),
        pass,
        fromName,
        smtpHost: (process.env[`INBOX_${i}_SMTP_HOST`] || smtpHost).trim(),
        smtpPort: Number(process.env[`INBOX_${i}_SMTP_PORT`] || smtpPort),
        smtpSecure,
        imapHost: (process.env[`INBOX_${i}_IMAP_HOST`] || imapHost).trim(),
        imapPort: Number(process.env[`INBOX_${i}_IMAP_PORT`] || imapPort)
      });
    }
  }

  if (pool.length === 0 && process.env.SMTP_USER && process.env.SMTP_PASS) {
    pool.push({
      id: 'inbox_primary',
      email: (process.env.SENDER_FROM_EMAIL || process.env.SMTP_USER).trim().toLowerCase(),
      smtpUser: process.env.SMTP_USER.trim(),
      pass: process.env.SMTP_PASS.trim().replace(/\s+/g, ''),
      fromName: defaultName,
      smtpHost,
      smtpPort,
      smtpSecure,
      imapHost,
      imapPort
    });
  }

  return pool;
}

// Cadence per Product Track (fzp | erp | hrm) — Plain-Text High-Deliverability Copy
const PRODUCT_SEQUENCES = {
  fzp: [
    {
      step: 1,
      delayDays: 0,
      buildEmail: (lead, senderName) => {
        const greet = pickVariant(lead.email, ['Hi', 'Hey', 'Hello']);
        const subjPrefix = pickVariant(lead.companyName, [
          '1-screen dispatch preview for',
          'Built a 1-screen workspace for',
          'Quick dispatch preview for'
        ]);
        const shortCo = lead.companyShortName || cleanCompanyShortName(lead.companyName);
        const fName = lead.firstName || extractCleanFirstName(lead.contactName, lead.email, lead.companyName);
        const compPain = lead.detectedSoftware
          ? `tired of ${lead.detectedSoftware}'s multi-menu clutter or per-tech add-on fees`
          : `tired of tapping through 6 menus in the truck or paying $250-$500+/mo in per-tech software fees`;
        const sigName = (senderName || process.env.SENDER_FROM_NAME || 'Usama Malik').trim();
        const sigBlock = /fieldzenpro/i.test(sigName) ? sigName : `${sigName}\nFieldZenPro Engineering`;
        return {
          subject: `${subjPrefix} ${shortCo}`,
          text: [
            `${greet} ${fName},`,
            ``,
            `I saw ${shortCo}${lead.city ? ' in ' + lead.city : ''} and put together a working 1-screen dispatch and truck workspace preloaded with your shop details (zero signup form):`,
            ``,
            `${lead.magicLink}`,
            ``,
            `We built FieldZenPro for ${lead.trade || 'field service'} crews ${compPain}. It saves job notes offline in zero-signal basements, texts Good/Better/Best quotes + Card/ACH links, syncs 2-way with QuickBooks Online, and covers your whole 5-user team for $49.99/mo month-to-month (or up to 25 users on Pro for $149.99/mo).`,
            ``,
            `If you click around for 20 seconds and want any custom checklist or field added for your techs, reply here and I'll set it up for you personally.`,
            ``,
            `Best,`,
            sigBlock,
            ``,
            `PS - Reply "no" anytime if not relevant and I won't follow up.`
          ].join('\n')
        };
      }
    },
    {
      step: 2,
      delayDays: 4,
      buildEmail: (lead, senderName, initialSubject) => {
        const greet = pickVariant(lead.email + ':2', ['Hi', 'Hey']);
        const shortCo = lead.companyShortName || cleanCompanyShortName(lead.companyName);
        const fName = lead.firstName || extractCleanFirstName(lead.contactName, lead.email, lead.companyName);
        const baseSubj = initialSubject || `Built a 1-screen workspace for ${shortCo}`;
        return {
          subject: baseSubj.startsWith('Re:') ? baseSubj : `Re: ${baseSubj}`,
          text: [
            `${greet} ${fName},`,
            ``,
            `Quick follow-up — most ${lead.trade || 'field service'} owners tell us their veteran techs hate bloated mobile apps that freeze when cell signal drops.`,
            ``,
            `Your preloaded ${shortCo} workspace link has "Truck Simple Mode" active (oversized 1-tap buttons for check-in, 2-way customer SMS, offline checklists, and automatic Google review texts on completion):`,
            ``,
            `${lead.magicLink}`,
            ``,
            `Worth a 20-second look, or are you already happy with your current dispatch setup?`,
            ``,
            `Best,`,
            `${(senderName || process.env.SENDER_FROM_NAME || 'Usama').split(' ')[0]}`
          ].join('\n')
        };
      }
    }
  ],
  erp: [
    {
      step: 1,
      delayDays: 0,
      buildEmail: (lead) => ({
        subject: `BOQ quotes, site ARFs & warehouse control for ${lead.companyName}`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `When commercial engineering and contracting firms like ${lead.companyName}${lead.city ? ' in ' + lead.city : ''} scale across multiple sites and warehouses, estimating lives in spreadsheets, site cash advances happen over chat, and procurement approvals stall.`,
          ``,
          `We built FzpERP specifically for commercial & industrial contractors — bringing BOQ & supply quotations, Amount Request Form (ARF) & cheque treasury control, multi-warehouse inventory, PO approvals, and offline field execution onto one private per-company system:`,
          ``,
          `https://erp.fieldzenpro.com/landing?company=${encodeURIComponent(lead.companyName)}`,
          ``,
          `You can click through the live interactive ERP preview right on that page with zero signup wall (plans start at $249/mo billed annually or $299/mo month-to-month — no $50k NetSuite implementation).`,
          ``,
          `Open to a 10-minute walkthrough tailored to ${lead.companyName}'s estimation and procurement flow?`,
          ``,
          `Best,`,
          `${process.env.SENDER_FROM_NAME || 'FzpERP Enterprise Team'}`,
          `---`,
          `Reply "stop" anytime and I will never follow up again.`
        ].join('\n')
      })
    },
    {
      step: 2,
      delayDays: 3,
      buildEmail: (lead) => ({
        subject: `Re: BOQ quotes, site ARFs & warehouse control for ${lead.companyName}`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `Quick follow-up — the biggest margin leak we fix for commercial contractors is disconnected BOQ estimation, unapproved vendor POs, and untracked site imprest/cheque disbursements.`,
          ``,
          `In FzpERP, an approved BOQ quotation flows straight into multi-stage procurement, warehouse GRNs, ARF fund releases, and paginated user audit trails on one screen:`,
          `https://erp.fieldzenpro.com/landing?company=${encodeURIComponent(lead.companyName)}`,
          ``,
          `If you tell me how many estimators and warehouses ${lead.companyName} runs, I can spin up a private company workspace pre-configured for your team today.`,
          ``,
          `Best,`,
          `${process.env.SENDER_FROM_NAME || 'FzpERP Enterprise Team'}`,
          `---`,
          `Reply "stop" to opt out.`
        ].join('\n')
      })
    },
    {
      step: 3,
      delayDays: 7,
      buildEmail: (lead) => ({
        subject: `Private per-company ERP workflow for ${lead.companyName}?`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `Unlike rigid legacy ERPs that take 6-9 months of consultants, FzpERP gives ${lead.companyName} an isolated company workspace with custom approval gates, branded PDF letterheads, and optional 1-click payroll ledger sync.`,
          ``,
          `Would Tuesday or Thursday work for a brief 10-minute executive demo, or would you prefer a private sandbox login sent over email?`,
          ``,
          `Best,`,
          `${process.env.SENDER_FROM_NAME || 'FzpERP Enterprise Team'}`,
          `---`,
          `Reply "stop" to opt out.`
        ].join('\n')
      })
    },
    {
      step: 4,
      delayDays: 14,
      buildEmail: (lead) => ({
        subject: `Closing the loop for ${lead.companyName}`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `Last note from me so I don't crowd your inbox. Whenever ${lead.companyName} evaluates consolidating BOQ estimation, multi-warehouse stock, and site treasury onto one ERP, our live interactive preview is always open here:`,
          `https://erp.fieldzenpro.com/landing`,
          ``,
          `Wishing your projects a profitable quarter!`,
          `${process.env.SENDER_FROM_NAME || 'FzpERP Enterprise Team'}`
        ].join('\n')
      })
    }
  ],
  hrm: [
    {
      step: 1,
      delayDays: 0,
      buildEmail: (lead) => ({
        subject: `13-step payroll & field attendance -> 1-click GL sync for ${lead.companyName}`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `For multi-person operations like ${lead.companyName}${lead.city ? ' in ' + lead.city : ''}, month-end payroll usually means chasing shift/field attendance, tracking salary advances or employee loans in Excel, and manually keying journal entries into accounting.`,
          ``,
          `We built Enterprise HRM to run completely standalone (or 1-click linked to your ERP) — automating shift & field attendance, employee loans/advances, end-of-service settlements, and 13-step statutory payroll into balanced double-entry vouchers (Dr = Cr):`,
          ``,
          `https://hrm.fieldzenpro.com/?company=${encodeURIComponent(lead.companyName)}`,
          ``,
          `You can test the live 4-tab payroll & attendance sandbox right on that page with zero signup wall (flat company tiers from $119/mo annual or $149/mo monthly — without $12-$22 per-employee monthly bloat).`,
          ``,
          `Worth a quick 30-second look before your next payroll run?`,
          ``,
          `Best,`,
          `${process.env.SENDER_FROM_NAME || 'Enterprise HRM Team'}`,
          `---`,
          `Reply "stop" anytime and I will never follow up again.`
        ].join('\n')
      })
    },
    {
      step: 2,
      delayDays: 3,
      buildEmail: (lead) => ({
        subject: `Re: 13-step payroll & field attendance -> 1-click GL sync for ${lead.companyName}`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `Quick follow-up — most HR tools charge $10-$20 per head every month and still leave finance reconciling loan deductions, overtime, and statutory withholdings by hand.`,
          ``,
          `On Enterprise HRM, a 60-person company saves 50-70% vs per-seat payroll platforms while getting instant role-switcher access for HR, Managers, and Employees:`,
          `https://hrm.fieldzenpro.com/login`,
          ``,
          `Happy to configure ${lead.companyName}'s shift rules and salary structure in a private trial if helpful.`,
          ``,
          `Best,`,
          `${process.env.SENDER_FROM_NAME || 'Enterprise HRM Team'}`,
          `---`,
          `Reply "stop" to opt out.`
        ].join('\n')
      })
    },
    {
      step: 3,
      delayDays: 7,
      buildEmail: (lead) => ({
        subject: `Eliminating month-end payroll spreadsheets at ${lead.companyName}`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `If your HR or finance team still spends 2+ days reconciling attendance, cash advances, and payslips every cycle, we can import ${lead.companyName}'s roster and run a parallel test payroll cycle in under 30 minutes.`,
          ``,
          `Reply "sandbox" and I'll send over a dedicated workspace login tailored to your headcount.`,
          ``,
          `Best,`,
          `${process.env.SENDER_FROM_NAME || 'Enterprise HRM Team'}`,
          `---`,
          `Reply "stop" to opt out.`
        ].join('\n')
      })
    },
    {
      step: 4,
      delayDays: 14,
      buildEmail: (lead) => ({
        subject: `Closing the loop for ${lead.companyName} HR & Payroll`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `Final note from me so I don't clutter your inbox. You can explore the live Enterprise HRM & 13-Step Payroll sandbox anytime here: https://hrm.fieldzenpro.com`,
          ``,
          `All the best to you and the ${lead.companyName} team!`,
          `${process.env.SENDER_FROM_NAME || 'Enterprise HRM Team'}`
        ].join('\n')
      })
    }
  ]
};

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

function cellToString(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'object' && val.text) return String(val.text).trim();
  if (typeof val === 'object' && val.hyperlink) return String(val.hyperlink).trim();
  return String(val).trim();
}

async function readLeadsFromExcel() {
  const latestXlsx = LEADS_XLSX.replace(/\.xlsx$/i, '_latest.xlsx');
  let targetXlsx = LEADS_XLSX;
  if (fs.existsSync(latestXlsx) && fs.existsSync(LEADS_XLSX)) {
    if (fs.statSync(latestXlsx).mtimeMs > fs.statSync(LEADS_XLSX).mtimeMs) {
      targetXlsx = latestXlsx;
    }
  }
  if (!fs.existsSync(targetXlsx)) {
    throw new Error(`Excel lead file not found at ${LEADS_XLSX}. Run Agent 1 first (npm run agent1).`);
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(targetXlsx);
  const ws = wb.getWorksheet('US Field Service Leads') || wb.worksheets[0];
  const leads = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const companyName = cellToString(row.getCell(1).value);
    const contactName = cellToString(row.getCell(2).value);
    const email = cellToString(row.getCell(3).value).toLowerCase();
    const emailStatus = cellToString(row.getCell(4).value);
    const mxActive = cellToString(row.getCell(5).value);
    const phone = cellToString(row.getCell(6).value);
    const address = cellToString(row.getCell(8).value);
    const city = cellToString(row.getCell(9).value);
    const state = cellToString(row.getCell(10).value);
    const trade = cellToString(row.getCell(12).value);
    const website = cellToString(row.getCell(13).value);
    let magicLink = cellToString(row.getCell(15).value);
    const rawScore = cellToString(row.getCell(18).value);
    const emailScore = rawScore !== '' && !Number.isNaN(Number(rawScore)) ? Number(rawScore) : 0;
    const emailTier = cellToString(row.getCell(19).value) || 'Invalid';
    const bounceSafetyLabel = cellToString(row.getCell(21).value) || '';
    const isBounceSafe =
      mxActive === 'Yes' &&
      emailScore >= 75 &&
      (emailTier === 'Grade A' || emailTier === 'Grade B') &&
      !/Pattern|Web Form|Unverified|Hold|Rejected|Invalid/i.test(`${emailStatus} ${bounceSafetyLabel}`);

    if (!companyName || !email) return;
    if (!magicLink) {
      magicLink = generateMagicLink({ companyName, contactName, email, phone, address, city, state, trade });
    }
    leads.push({ rowNumber, companyName, contactName, email, emailStatus, mxActive, emailScore, emailTier, bounceSafe: isBounceSafe, phone, address, city, state, trade, website, magicLink });
  });
  return { wb, ws, leads };
}

async function notifyFounderOfReply(alertObj) {
  const alerts = loadJson(ALERTS_FILE, []);
  alerts.unshift(alertObj);
  saveJson(ALERTS_FILE, alerts);

  console.log('\n================================================================');
  console.log(`🚨 [FOUNDER REPLY ALERT] ${alertObj.companyName} (${alertObj.fromEmail}) REPLIED!`);
  console.log(`   Subject : ${alertObj.subject}`);
  console.log(`   Snippet : ${alertObj.snippet}`);
  console.log(`   Action  : Automated follow-ups PAUSED. Reply personally now!`);
  console.log('================================================================\n');

  // 1. Optional Slack / Discord Webhook Alert
  if (process.env.SLACK_WEBHOOK_URL) {
    try {
      await fetch(process.env.SLACK_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `🚨 *Lead Replied — Personal Reply Needed!*\n*Company:* ${alertObj.companyName}\n*From:* ${alertObj.fromEmail}\n*Subject:* ${alertObj.subject}\n*Message:* ${alertObj.snippet}`
        })
      });
    } catch { /* non-fatal */ }
  }

  // 2. Optional Telegram Instant Push Alert
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) {
    try {
      await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: process.env.TELEGRAM_CHAT_ID,
          text: `🚨 FieldZenPro Lead Replied!\nCompany: ${alertObj.companyName}\nEmail: ${alertObj.fromEmail}\nSubject: ${alertObj.subject}\n\n${alertObj.snippet}`
        })
      });
    } catch { /* non-fatal */ }
  }

  // 3. Founder Email Alert via SMTP if configured
  if (process.env.SMTP_USER && process.env.SMTP_PASS && process.env.FOUNDER_ALERT_EMAIL) {
    try {
      const transporter = createSmtpTransport();
      await transporter.sendMail({
        from: process.env.SENDER_FROM_EMAIL || process.env.SMTP_USER,
        to: process.env.FOUNDER_ALERT_EMAIL,
        subject: `🔥 LEAD REPLIED: ${alertObj.companyName} (${alertObj.fromEmail})`,
        text: `Automated follow-ups have been paused for ${alertObj.companyName}.\n\nFrom: ${alertObj.fromEmail}\nSubject: ${alertObj.subject}\n\nSnippet:\n${alertObj.snippet}\n\nReply to them personally directly from your inbox!`
      });
    } catch { /* non-fatal */ }
  }
}

function parseSimpleCsv(raw) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

function readLeadsFromCleanedCsv(csvPath) {
  const raw = fs.readFileSync(csvPath, 'utf8');
  const rows = parseSimpleCsv(raw);
  const leads = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 11) continue;
    const email = (r[0] || '').trim().toLowerCase();
    const firstName = (r[1] || 'there').trim();
    const companyName = (r[2] || '').trim();
    const companyShortName = (r[3] || '').trim() || cleanCompanyShortName(companyName);
    const city = (r[4] || '').trim();
    const state = (r[5] || '').trim();
    const trade = (r[6] || '').trim();
    const detectedSoftware = (r[7] || '').trim();
    const phone = (r[8] || '').trim();
    const website = (r[9] || '').trim();
    const magicLink = (r[10] || '').trim();
    const emailTier = (r[11] || 'Grade A').trim();
    const emailScore = Number(r[12] || 95);
    if (!email || !companyName || !magicLink) continue;
    leads.push({
      rowNumber: null,
      companyName,
      companyShortName,
      contactName: firstName,
      firstName,
      email,
      emailStatus: 'Verified',
      mxActive: 'Yes',
      emailScore,
      emailTier,
      bounceSafe: true,
      phone,
      address: '',
      city,
      state,
      trade,
      detectedSoftware,
      website,
      magicLink
    });
  }
  return leads;
}

function createSmtpTransportForInbox(inbox) {
  return nodemailer.createTransport({
    host: inbox.smtpHost || 'smtp.gmail.com',
    port: Number(inbox.smtpPort || 465),
    secure: inbox.smtpSecure !== false,
    auth: {
      user: inbox.smtpUser || inbox.email,
      pass: inbox.pass
    }
  });
}

function createSmtpTransport() {
  const pool = loadConfiguredInboxes();
  if (pool.length > 0) return createSmtpTransportForInbox(pool[0]);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE || 'true') === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
}

async function checkImapForReplies(state) {
  const pool = loadConfiguredInboxes();
  const imapTargets = pool.length > 0
    ? pool.map(ib => ({ email: ib.email, user: ib.smtpUser || ib.email, pass: ib.pass, host: ib.imapHost, port: ib.imapPort }))
    : (process.env.IMAP_USER && process.env.IMAP_PASS
      ? [{ email: process.env.IMAP_USER, user: process.env.IMAP_USER, pass: process.env.IMAP_PASS, host: process.env.IMAP_HOST || 'imap.gmail.com', port: Number(process.env.IMAP_PORT || 993) }]
      : []);

  if (imapTargets.length === 0) {
    console.log('[Reply Monitor] No Google Workspace inboxes configured in .env yet — skipping live IMAP poll.');
    return 0;
  }

  let newReplies = 0;
  for (const target of imapTargets) {
    const client = new ImapFlow({
      host: target.host || 'imap.gmail.com',
      port: Number(target.port || 993),
      secure: true,
      auth: { user: target.user, pass: target.pass },
      logger: false
    });

    try {
      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      try {
        const since = new Date(Date.now() - 14 * 86400000);
        for await (const msg of client.fetch({ since }, { envelope: true, source: true })) {
          const sender = (msg.envelope?.from?.[0]?.address || '').toLowerCase();
          if (!sender || !state.leads[sender]) continue;
          const leadState = state.leads[sender];
          if (leadState.status === 'REPLIED_PAUSED' || leadState.status === 'OPTED_OUT') continue;

          const rawSource = msg.source ? msg.source.toString('utf8') : '';
          const optOut = /\b(unsubscribe|stop|remove me|not interested|no thanks)\b/i.test(rawSource);
          leadState.status = optOut ? 'OPTED_OUT' : 'REPLIED_PAUSED';
          leadState.repliedAt = new Date().toISOString();

          if (!optOut) {
            newReplies++;
            await notifyFounderOfReply({
              companyName: leadState.companyName,
              fromEmail: sender,
              toInbox: target.email,
              subject: msg.envelope?.subject || 'Re: FieldZenPro',
              snippet: rawSource.slice(0, 280).replace(/\s+/g, ' '),
              repliedAt: leadState.repliedAt
            });
          }
        }
      } finally {
        lock.release();
      }
      await client.logout();
    } catch (err) {
      console.warn(`[Reply Monitor] IMAP check warning (${target.email}):`, err.message);
    }
  }
  return newReplies;
}

async function main() {
  const args = process.argv.slice(2);
  const inboxPool = loadConfiguredInboxes();
  const forceDryRun = args.includes('--dry-run') || inboxPool.length === 0;
  const checkRepliesOnly = args.includes('--check-replies');
  const verifiedOnly = args.includes('--verified-only') || String(process.env.SEND_VERIFIED_ONLY || 'true').toLowerCase() !== 'false';
  const simIdx = args.indexOf('--simulate-reply');
  const simulateEmail = simIdx !== -1 ? (args[simIdx + 1] || '').toLowerCase() : '';
  const testIdx = args.indexOf('--send-test');
  const sendTestEmail = testIdx !== -1 ? (args[testIdx + 1] || '').trim() : '';
  const prodIdx = args.indexOf('--product');
  const rawProd = (prodIdx !== -1 ? (args[prodIdx + 1] || '') : (process.env.PRODUCT_TRACK || 'fzp')).toLowerCase();
  const productTrack = PRODUCT_SEQUENCES[rawProd] ? rawProd : 'fzp';
  const SEQUENCE_STEPS = PRODUCT_SEQUENCES[productTrack];
  const waveIdx = args.indexOf('--wave');
  const selectedWave = (waveIdx !== -1 ? (args[waveIdx + 1] || '1') : (process.env.OUTREACH_WAVE || '1')).toLowerCase();

  console.log(`=== Growth Agent 3: Multi-Inbox Google Workspace Sequencer [Track: ${productTrack.toUpperCase()} | Inboxes: ${inboxPool.length}] ===`);
  if (sendTestEmail) {
    const sampleLead = {
      companyName: 'Northstar Mechanical LLC',
      companyShortName: 'Northstar Mechanical',
      contactName: 'Robert',
      firstName: 'Robert',
      email: sendTestEmail,
      city: 'Dallas',
      state: 'TX',
      trade: 'HVAC & Mechanical',
      detectedSoftware: 'Jobber',
      tradePreset: 'hvac'
    };
    sampleLead.magicLink = generateMagicLink(sampleLead);
    const activeInbox = inboxPool[0];
    const rendered = SEQUENCE_STEPS[0].buildEmail(sampleLead, activeInbox?.fromName);
    if (forceDryRun) {
      console.log('[DRY RUN TEST PREVIEW] Add INBOX_1_EMAIL & INBOX_1_PASS in .env to deliver live.\nSubject:', rendered.subject, '\n\n' + rendered.text);
      return;
    }
    const transporter = createSmtpTransportForInbox(activeInbox);
    await transporter.sendMail({
      from: `"${activeInbox.fromName}" <${activeInbox.email}>`,
      to: sendTestEmail,
      subject: `[TEST] ${rendered.subject}`,
      text: rendered.text
    });
    console.log(`[TEST SENT] Delivered sample personalized Magic-Link email from ${activeInbox.email} to ${sendTestEmail}!`);
    return;
  }

  let wb = null;
  let ws = null;
  let leads = [];
  const targetWaveCsv = WAVE_CSVS[selectedWave] || WAVE_CSVS['1'];
  if (productTrack === 'fzp' && fs.existsSync(targetWaveCsv)) {
    leads = readLeadsFromCleanedCsv(targetWaveCsv);
    console.log(`[Lead Source] Loaded ${leads.length} cleaned & prioritized leads from ${path.basename(targetWaveCsv)} (Wave: ${selectedWave}).`);
  } else {
    const excelRes = await readLeadsFromExcel();
    wb = excelRes.wb;
    ws = excelRes.ws;
    leads = excelRes.leads.map(l => ({
      ...l,
      firstName: extractCleanFirstName(l.contactName, l.email, l.companyName),
      companyShortName: cleanCompanyShortName(l.companyName),
      contactName: extractCleanFirstName(l.contactName, l.email, l.companyName)
    }));
  }

  const state = loadJson(STATE_FILE, { leads: {}, dailySent: {}, inboxDailySent: {} });
  state.dailySent = state.dailySent || {};
  state.inboxDailySent = state.inboxDailySent || {};
  const suppression = new Set(loadJson(SUPPRESSION_FILE, []));

  // Sync leads into campaign state
  for (const l of leads) {
    if (!state.leads[l.email]) {
      state.leads[l.email] = {
        email: l.email,
        companyName: l.companyName,
        contactName: l.firstName || l.contactName,
        currentStep: 0,
        lastSentAt: null,
        assignedInbox: null,
        initialSubject: null,
        status: 'ACTIVE',
        magicLink: l.magicLink
      };
    }
  }

  // Handle simulated reply test (verifies pause + alert pipeline end-to-end!)
  if (simulateEmail && state.leads[simulateEmail]) {
    const ls = state.leads[simulateEmail];
    ls.status = 'REPLIED_PAUSED';
    ls.repliedAt = new Date().toISOString();
    await notifyFounderOfReply({
      companyName: ls.companyName,
      fromEmail: simulateEmail,
      subject: `Re: ${ls.initialSubject || '1-screen dispatch preview for ' + ls.companyName}`,
      snippet: 'Hey, I just clicked our personalized link — can we jump on a quick call Thursday to customize our truck checklist?',
      repliedAt: ls.repliedAt
    });
  }

  // Check IMAP across all connected Google Workspace inboxes for real replies before sending any follow-ups!
  await checkImapForReplies(state);

  if (!checkRepliesOnly) {
    const maxPerInbox = Number(process.env.MAX_DAILY_PER_INBOX || 30);
    const totalDailyCap = inboxPool.length > 0
      ? Math.min(Number(process.env.MAX_DAILY_EMAILS || (inboxPool.length * maxPerInbox)), inboxPool.length * maxPerInbox)
      : Number(process.env.MAX_DAILY_EMAILS || 30);

    const todayKey = new Date().toISOString().slice(0, 10);
    state.inboxDailySent[todayKey] = state.inboxDailySent[todayKey] || {};
    const alreadySentToday = forceDryRun ? 0 : Number(state.dailySent[todayKey] || 0);
    const remainingToday = Math.max(0, totalDailyCap - alreadySentToday);

    const transportMap = new Map();
    if (!forceDryRun) {
      for (const ib of inboxPool) {
        transportMap.set(ib.email, createSmtpTransportForInbox(ib));
      }
    }

    const previews = [];
    let processedCount = 0;
    let rrCursor = 0;

    function pickNextAvailableInbox(preferredEmail) {
      if (forceDryRun) {
        const simIdx = (rrCursor++) % 6;
        const simDomains = ['getfieldzenpro.com', 'tryfieldzenpro.com', 'fieldzenproapp.com'];
        const simUsers = ['usama', 'sam'];
        const simEmail = `${simUsers[simIdx % 2]}@${simDomains[Math.floor(simIdx / 2)]}`;
        return { email: preferredEmail || simEmail, fromName: process.env.SENDER_FROM_NAME || 'Usama Malik' };
      }
      if (preferredEmail) {
        const sticky = inboxPool.find(x => x.email === preferredEmail);
        if (sticky && Number(state.inboxDailySent[todayKey][sticky.email] || 0) < maxPerInbox) {
          return sticky;
        }
        if (sticky) return null; // Sticky inbox hit today's 30/day cap; wait until tomorrow so thread stays on same sender!
      }
      for (let tries = 0; tries < inboxPool.length; tries++) {
        const candidate = inboxPool[(rrCursor++) % inboxPool.length];
        const used = Number(state.inboxDailySent[todayKey][candidate.email] || 0);
        if (used < maxPerInbox) return candidate;
      }
      return null;
    }

    console.log(forceDryRun
      ? '[MODE] Safe Dry-Run Preview Mode (no live Google Workspace inboxes in .env yet — generating 6-inbox rotated previews).'
      : `[MODE] Live Multi-Inbox Sending Active (${inboxPool.length} inbox(es) × ${maxPerInbox}/day, sent today: ${alreadySentToday}/${totalDailyCap}).`);

    for (const lead of leads) {
      if (processedCount >= (forceDryRun ? Math.min(30, totalDailyCap) : remainingToday)) break;
      if (suppression.has(lead.email)) continue;
      if (lead.mxActive !== 'Yes' || lead.emailScore < 75) continue;
      if (verifiedOnly && (!lead.bounceSafe || /Pattern|Web Form|Unverified|Hold|Rejected/i.test(lead.emailStatus))) continue;

      const ls = state.leads[lead.email];
      if (!ls || ls.status !== 'ACTIVE') continue;

      const nextStepNum = ls.currentStep + 1;
      const stepDef = SEQUENCE_STEPS.find(s => s.step === nextStepNum);
      if (!stepDef) {
        ls.status = 'COMPLETED_SEQUENCE';
        continue;
      }

      if (ls.lastSentAt && nextStepNum > 1) {
        const daysElapsed = (Date.now() - new Date(ls.lastSentAt).getTime()) / 86400000;
        const prevDelay = SEQUENCE_STEPS.find(s => s.step === ls.currentStep)?.delayDays || 0;
        if (daysElapsed < (stepDef.delayDays - prevDelay)) continue;
      }

      const chosenInbox = pickNextAvailableInbox(ls.assignedInbox);
      if (!chosenInbox) continue;

      const rendered = stepDef.buildEmail(lead, chosenInbox.fromName, ls.initialSubject);
      if (forceDryRun) {
        previews.push({
          mode: 'DRY_RUN_PREVIEW',
          productTrack,
          wave: selectedWave,
          fromInbox: chosenInbox.email,
          to: lead.email,
          firstName: lead.firstName,
          companyName: lead.companyName,
          detectedSoftware: lead.detectedSoftware || '',
          step: nextStepNum,
          subject: rendered.subject,
          magicLink: lead.magicLink,
          body: rendered.text
        });
      } else {
        if (processedCount > 0) {
          const minDelayMs = Number(process.env.MIN_SEND_DELAY_MS || 45000);
          const jitterMs = Math.floor(Math.random() * 35000);
          await new Promise(r => setTimeout(r, minDelayMs + jitterMs));
        }
        const transporter = transportMap.get(chosenInbox.email);
        await transporter.sendMail({
          from: `"${chosenInbox.fromName}" <${chosenInbox.email}>`,
          to: lead.email,
          subject: rendered.subject,
          text: rendered.text
        });
        ls.currentStep = nextStepNum;
        ls.lastSentAt = new Date().toISOString();
        ls.assignedInbox = chosenInbox.email;
        if (nextStepNum === 1) ls.initialSubject = rendered.subject;
        state.dailySent[todayKey] = Number(state.dailySent[todayKey] || 0) + 1;
        state.inboxDailySent[todayKey][chosenInbox.email] = Number(state.inboxDailySent[todayKey][chosenInbox.email] || 0) + 1;
        saveJson(STATE_FILE, state);
      }
      processedCount++;
    }

    if (previews.length > 0) {
      saveJson(PREVIEWS_FILE, previews);
      console.log(`Generated ${previews.length} personalized Magic-Link email previews in: ${PREVIEWS_FILE}`);
    } else {
      console.log(`Processed ${processedCount} live sequence email(s).`);
    }
  }

  saveJson(STATE_FILE, state);
  if (wb && ws) {
    try {
      for (const lead of leads) {
        if (!lead.rowNumber) continue;
        const ls = state.leads[lead.email];
        if (!ls) continue;
        const statusText =
          ls.status === 'REPLIED_PAUSED'
            ? 'REPLIED — REPLY PERSONALLY'
            : ls.status === 'OPTED_OUT'
            ? 'OPTED OUT'
            : ls.currentStep > 0
            ? `Sent Step ${ls.currentStep}`
            : 'Queued Step 1 (Magic Link Ready)';
        ws.getRow(lead.rowNumber).getCell(17).value = statusText;
      }
      await wb.xlsx.writeFile(LEADS_XLSX);
      console.log('Campaign state & Excel lead statuses synchronized.');
    } catch (err) {
      if (err && (err.code === 'EBUSY' || err.code === 'EPERM')) {
        console.log('Campaign state saved (us_field_service_leads.xlsx is currently open in Excel; status column will sync next time Excel is closed).');
      } else {
        throw err;
      }
    }
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('Agent 3 error:', err);
    process.exit(1);
  });
}
