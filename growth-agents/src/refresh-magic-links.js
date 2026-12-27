'use strict';
const fs = require('fs');
const path = require('path');
const { generateMagicLink, decodeMagicLink } = require('./magicLink');
const { classifyTrade, exportLeadsToExcel } = require('./agent1-lead-finder');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');
const DATA_DIR = path.join(__dirname, '..', 'data');
const JSON_PATH = path.join(OUTPUT_DIR, 'us_field_service_leads.json');
const STATE_PATH = path.join(DATA_DIR, 'campaign_state.json');

async function run() {
  const leads = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
  const campaignState = fs.existsSync(STATE_PATH)
    ? JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'))
    : { leads: {} };

  const countsTotal = {};
  const countsSafe = {};

  const fireIdentityRx = /fire|alarm|extinguish|suppress|ansul|safety|protect|nfpa|hood|guard|alert|signal|detect/i;

  for (const lead of leads) {
    // Re-classify prioritizing: 1) companyName, 2) website domain, 3) discovery source/trade hint
    // Guard against legacy combined "Fire Protection & Sprinkler" labels when company has zero fire/safety identity
    let fallbackHint = `${lead.source || ''} ${lead.trade || ''}`;
    if (
      /fire\s*protection/i.test(fallbackHint) &&
      !fireIdentityRx.test(`${lead.companyName || ''} ${lead.website || ''} ${lead.email || ''}`)
    ) {
      fallbackHint = 'Irrigation & Outdoor Water Service';
    }
    const classified = classifyTrade(
      lead.companyName,
      lead.website || '',
      fallbackHint
    );
    lead.trade = classified.label;
    lead.tradePreset = classified.preset;
    lead.magicLink = generateMagicLink(lead);

    const decoded = decodeMagicLink(lead.magicLink);
    if (!decoded || decoded.trade !== lead.tradePreset) {
      throw new Error(`MagicLink verification mismatch for ${lead.companyName}`);
    }

    countsTotal[lead.tradePreset] = (countsTotal[lead.tradePreset] || 0) + 1;
    if (lead.bounceSafe && lead.email) {
      countsSafe[lead.tradePreset] = (countsSafe[lead.tradePreset] || 0) + 1;
    }
  }

  const acumen = leads.find((l) => String(l.website || '').includes('acumenserviceco.com'));
  await exportLeadsToExcel(leads, acumen, campaignState);

  console.log('=== 14-Niche Magic Link Refresh Complete ===');
  console.log(`Total Leads Upgraded: ${leads.length}`);
  console.log('Trade Preset Breakdown (All Leads / Bounce-Safe Emails):');
  Object.keys(countsTotal)
    .sort((a, b) => countsTotal[b] - countsTotal[a])
    .forEach((k) => {
      console.log(`  - ${k.padEnd(16)} : ${String(countsTotal[k]).padStart(6)} total | ${String(countsSafe[k] || 0).padStart(6)} bounce-safe`);
    });
}

run().catch((err) => {
  console.error('Refresh error:', err);
  process.exit(1);
});
