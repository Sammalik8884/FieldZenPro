'use strict';
require('dotenv').config();
const path = require('path');
const { spawn } = require('child_process');

const ROOT_DIR = path.join(__dirname, '..');
const REPLY_POLL_MINUTES = Math.max(5, Number(process.env.REPLY_POLL_MINUTES || 15));

let lastDailyRunDate = '';
let running = false;

function runScript(scriptName, args = []) {
  return new Promise((resolve) => {
    console.log(`\n[Autopilot ${new Date().toISOString()}] Running ${scriptName} ${args.join(' ')}`);
    const child = spawn(process.execPath, [path.join(__dirname, scriptName), ...args], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      env: process.env
    });
    child.on('close', (code) => resolve(code));
  });
}

function getEasternClock() {
  const now = new Date();
  const est = new Date(now.getTime() - 5 * 3600000);
  return {
    dateKey: est.toISOString().slice(0, 10),
    dayOfWeek: est.getUTCDay(), // 1..5 = Mon..Fri
    hour: est.getUTCHours()
  };
}

async function tick() {
  if (running) return;
  running = true;
  try {
    // 1. Always check inbox for prospect replies first so follow-ups pause immediately
    await runScript('agent3-email-sequencer.js', ['--check-replies']);

    // 2. Once per US business day (Mon–Fri, 8 AM – 5 PM US Eastern), discover new leads & send daily batch
    const { dateKey, dayOfWeek, hour } = getEasternClock();
    const isWeekdayBusinessHour = dayOfWeek >= 1 && dayOfWeek <= 5 && hour >= 8 && hour <= 17;

    if (isWeekdayBusinessHour && lastDailyRunDate !== dateKey) {
      console.log(`[Autopilot] Starting daily US lead discovery + outreach cycle for ${dateKey}...`);
      await runScript('agent1-lead-finder.js');
      await runScript('agent2-social-pain-scout.js');
      await runScript('agent3-email-sequencer.js');
      lastDailyRunDate = dateKey;
      console.log(`[Autopilot] Completed daily cycle for ${dateKey}. Watching replies every ${REPLY_POLL_MINUTES} min.`);
    }
  } finally {
    running = false;
  }
}

console.log('=== FieldZenPro Outbound Autopilot Started ===');
console.log(`• Polling IMAP replies every ${REPLY_POLL_MINUTES} minutes`);
console.log('• Running Agent 1 (US Lead Vault) + Agent 2 (Reddit Scout) + Agent 3 (Daily Capped Send) Mon–Fri 8am–5pm US Eastern');
console.log('Press Ctrl+C anytime to stop.\n');

tick();
setInterval(tick, REPLY_POLL_MINUTES * 60 * 1000);
