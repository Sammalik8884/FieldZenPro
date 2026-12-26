'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const nodemailer = require('nodemailer');
const { ImapFlow } = require('imapflow');
const { generateMagicLink } = require('./magicLink');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');
const DATA_DIR = path.join(__dirname, '..', 'data');
const LEADS_XLSX = path.join(OUTPUT_DIR, 'us_field_service_leads.xlsx');
const STATE_FILE = path.join(DATA_DIR, 'campaign_state.json');
const SUPPRESSION_FILE = path.join(DATA_DIR, 'suppression_list.json');
const PREVIEWS_FILE = path.join(OUTPUT_DIR, 'outbox_previews.json');
const ALERTS_FILE = path.join(OUTPUT_DIR, 'replied_alerts.json');

// 4-Stage Cadence per Product Track (fzp | erp | hrm)
const PRODUCT_SEQUENCES = {
  fzp: [
    {
      step: 1,
      delayDays: 0,
      buildEmail: (lead) => ({
        subject: `Built a 1-screen dispatch workspace for ${lead.companyName}`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `I noticed ${lead.companyName}${lead.city ? ' in ' + lead.city : ''} and put together a live 1-screen dispatch & mobile truck workspace preloaded with your company name so you can test it with zero signup forms:`,
          ``,
          `${lead.magicLink}`,
          ``,
          `We built FieldZenPro specifically for ${lead.trade || 'field service'} owners and veteran technicians who hate scrolling through 6 menus in the truck just to check in, send a Good/Better/Best quote, and text an ACH/Card invoice. It works offline in zero-signal basements, syncs 2-way with QuickBooks Online, and starts at $29.99/mo month-to-month.`,
          ``,
          `Take a 20-second click around your link above — if there's a specific field or checklist your crew uses, reply here and I'll configure it for you personally.`,
          ``,
          `Best,`,
          `${process.env.SENDER_FROM_NAME || 'FieldZenPro Engineering'}`,
          `---`,
          `Reply "stop" anytime and I will never follow up again.`
        ].join('\n')
      })
    },
    {
      step: 2,
      delayDays: 3,
      buildEmail: (lead) => ({
        subject: `Re: Built a 1-screen dispatch workspace for ${lead.companyName}`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `Quick follow-up — the #1 piece of feedback we hear from 50+ shop owners and lead techs is that most field software takes too much screen-hopping in the truck cab.`,
          ``,
          `Your preloaded ${lead.companyName} preview link has "Truck Simple Mode" turned on (giant 1-tap buttons for Call, 2-Way SMS, GPS, Start, and Complete + automatic Google Review text, works offline too):`,
          `${lead.magicLink}`,
          ``,
          `Worth a quick 30-second look?`,
          ``,
          `Best,`,
          `${process.env.SENDER_FROM_NAME || 'FieldZenPro Engineering'}`,
          `---`,
          `Reply "stop" to opt out.`
        ].join('\n')
      })
    },
    {
      step: 3,
      delayDays: 7,
      buildEmail: (lead) => ({
        subject: `Custom workflow for ${lead.companyName}?`,
        text: [
          `Hi ${lead.contactName || 'there'},`,
          ``,
          `Unlike Jobber or Housecall Pro where 2-way texting, Good/Better/Best estimates, and QuickBooks sync push your bill past $300-$500/mo, FieldZenPro includes them cleanly and adapts around ${lead.companyName}'s exact workflow (Growth plan is $79.99/mo for up to 10 techs).`,
          ``,
          `If you reply with 2 or 3 headaches in how you currently dispatch or chase unpaid invoices, I'll configure them straight into your preview link: ${lead.magicLink}`,
          ``,
          `Best,`,
          `${process.env.SENDER_FROM_NAME || 'FieldZenPro Engineering'}`,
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
          `I don't want to clutter your inbox while you're busy running jobs, so this is my last note. Your ${lead.companyName} 1-screen sandbox stays active anytime you want to test it: ${lead.magicLink}`,
          ``,
          `Wishing you and the crew a strong season!`,
          `${process.env.SENDER_FROM_NAME || 'FieldZenPro Engineering'}`
        ].join('\n')
      })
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

function createSmtpTransport() {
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
  if (!process.env.IMAP_USER || !process.env.IMAP_PASS) {
    console.log('[Reply Monitor] IMAP_USER / IMAP_PASS not set in .env yet — skipping live IMAP poll.');
    return 0;
  }

  const client = new ImapFlow({
    host: process.env.IMAP_HOST || 'imap.gmail.com',
    port: Number(process.env.IMAP_PORT || 993),
    secure: true,
    auth: { user: process.env.IMAP_USER, pass: process.env.IMAP_PASS },
    logger: false
  });

  let newReplies = 0;
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const since = new Date(Date.now() - 14 * 86400000);
      for await (const msg of client.fetch({ since }, { envelope: true, source: true })) {
        const sender = (msg.envelope?.from?.[0]?.address || '').toLowerCase();
        if (!sender || !state.leads[sender]) continue;
        const leadState = state.leads[sender];
        if (leadState.status === 'REPLIED_PAUSED') continue;

        const rawSource = msg.source ? msg.source.toString('utf8') : '';
        const optOut = /\b(unsubscribe|stop|remove me)\b/i.test(rawSource);
        leadState.status = optOut ? 'OPTED_OUT' : 'REPLIED_PAUSED';
        leadState.repliedAt = new Date().toISOString();

        if (!optOut) {
          newReplies++;
          await notifyFounderOfReply({
            companyName: leadState.companyName,
            fromEmail: sender,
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
    console.warn('[Reply Monitor] IMAP check warning:', err.message);
  }
  return newReplies;
}

async function main() {
  const args = process.argv.slice(2);
  const forceDryRun = args.includes('--dry-run') || !process.env.SMTP_USER || !process.env.SMTP_PASS;
  const checkRepliesOnly = args.includes('--check-replies');
  // Default SEND_VERIFIED_ONLY to true so only bounce-safe (Grade A & Grade B verbatim published + MX verified) emails are queued
  const verifiedOnly = args.includes('--verified-only') || String(process.env.SEND_VERIFIED_ONLY || 'true').toLowerCase() !== 'false';
  const simIdx = args.indexOf('--simulate-reply');
  const simulateEmail = simIdx !== -1 ? (args[simIdx + 1] || '').toLowerCase() : '';
  const testIdx = args.indexOf('--send-test');
  const sendTestEmail = testIdx !== -1 ? (args[testIdx + 1] || '').trim() : '';
  const prodIdx = args.indexOf('--product');
  const rawProd = (prodIdx !== -1 ? (args[prodIdx + 1] || '') : (process.env.PRODUCT_TRACK || 'fzp')).toLowerCase();
  const productTrack = PRODUCT_SEQUENCES[rawProd] ? rawProd : 'fzp';
  const SEQUENCE_STEPS = PRODUCT_SEQUENCES[productTrack];

  console.log(`=== Growth Agent 3: Email Sequencer & Reply Alerter [Track: ${productTrack.toUpperCase()}] ===`);
  if (sendTestEmail) {
    const sampleLead = {
      companyName: 'Acumen Service Co (Test Preview)',
      contactName: 'Mark',
      email: sendTestEmail,
      city: 'Portland',
      state: 'ME',
      trade: 'Mobile Equipment & HVAC',
      tradePreset: 'small_engine'
    };
    sampleLead.magicLink = generateMagicLink(sampleLead);
    const rendered = SEQUENCE_STEPS[0].buildEmail(sampleLead);
    if (forceDryRun) {
      console.log('[DRY RUN TEST PREVIEW] Add SMTP_USER & SMTP_PASS in .env to deliver live.\nSubject:', rendered.subject, '\n\n' + rendered.text);
      return;
    }
    const transporter = createSmtpTransport();
    await transporter.sendMail({
      from: `"${process.env.SENDER_FROM_NAME || 'FieldZenPro'}" <${process.env.SENDER_FROM_EMAIL || process.env.SMTP_USER}>`,
      to: sendTestEmail,
      subject: `[TEST] ${rendered.subject}`,
      text: rendered.text
    });
    console.log(`[TEST SENT] Delivered sample personalized Magic-Link email to ${sendTestEmail}!`);
    return;
  }

  const { wb, ws, leads } = await readLeadsFromExcel();
  const state = loadJson(STATE_FILE, { leads: {}, dailySent: {} });
  state.dailySent = state.dailySent || {};
  const suppression = new Set(loadJson(SUPPRESSION_FILE, []));

  // Sync leads into campaign state
  for (const l of leads) {
    if (!state.leads[l.email]) {
      state.leads[l.email] = {
        email: l.email,
        companyName: l.companyName,
        contactName: l.contactName,
        currentStep: 0,
        lastSentAt: null,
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
      subject: `Re: Built a 1-screen dispatch workspace for ${ls.companyName}`,
      snippet: 'Hey, I just clicked our personalized link — can we jump on a quick call Thursday to customize our truck checklist?',
      repliedAt: ls.repliedAt
    });
  }

  // Check IMAP inbox for real replies before sending any follow-ups!
  await checkImapForReplies(state);

  if (!checkRepliesOnly) {
    const dailyLimit = Number(process.env.MAX_DAILY_EMAILS || 35);
    const todayKey = new Date().toISOString().slice(0, 10);
    const alreadySentToday = forceDryRun ? 0 : Number(state.dailySent[todayKey] || 0);
    const remainingToday = Math.max(0, dailyLimit - alreadySentToday);
    const transporter = forceDryRun ? null : createSmtpTransport();
    const previews = [];
    let processedCount = 0;

    console.log(forceDryRun
      ? '[MODE] Safe Dry-Run Preview Mode (SMTP_USER not set yet — generating personalized outbox previews).'
      : `[MODE] Live SMTP Sending Active (sent today: ${alreadySentToday}/${dailyLimit}, remaining cap: ${remainingToday}).`);

    for (const lead of leads) {
      if (processedCount >= (forceDryRun ? dailyLimit : remainingToday)) break;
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

      const rendered = stepDef.buildEmail(lead);
      if (forceDryRun) {
        previews.push({
          mode: 'DRY_RUN_PREVIEW',
          productTrack,
          to: lead.email,
          emailStatus: lead.emailStatus,
          companyName: lead.companyName,
          step: nextStepNum,
          subject: rendered.subject,
          magicLink: lead.magicLink,
          body: rendered.text
        });
      } else {
        if (processedCount > 0) {
          await new Promise(r => setTimeout(r, 2500 + Math.floor(Math.random() * 2000)));
        }
        await transporter.sendMail({
          from: `"${process.env.SENDER_FROM_NAME || 'FieldZenPro'}" <${process.env.SENDER_FROM_EMAIL || process.env.SMTP_USER}>`,
          to: lead.email,
          subject: rendered.subject,
          text: rendered.text
        });
        ls.currentStep = nextStepNum;
        ls.lastSentAt = new Date().toISOString();
        state.dailySent[todayKey] = Number(state.dailySent[todayKey] || 0) + 1;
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

  // Write updated statuses back into Excel Column 17 (gracefully tolerating EBUSY if workbook is open in Excel)
  saveJson(STATE_FILE, state);
  try {
    for (const lead of leads) {
      const ls = state.leads[lead.email];
      if (!ls) continue;
      const statusText =
        ls.status === 'REPLIED_PAUSED'
          ? 'REPLIED — REPLY PERSONALLY'
          : ls.status === 'OPTED_OUT'
          ? 'OPTED OUT'
          : ls.currentStep > 0
          ? `Sent Step ${ls.currentStep}/4`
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

if (require.main === module) {
  main().catch(err => {
    console.error('Agent 3 error:', err);
    process.exit(1);
  });
}
