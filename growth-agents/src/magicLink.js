'use strict';

function resolveMagicPresetKey(tradeRaw, companyRaw) {
  const exact = String(tradeRaw || '').trim().toLowerCase();
  const validExact = new Set([
    'hvac',
    'refrigeration',
    'plumbing',
    'electrical',
    'small_engine',
    'garage_door',
    'appliance',
    'pest_control',
    'locksmith',
    'fire_protection',
    'roofing',
    'irrigation',
    'chimney',
    'handyman'
  ]);
  if (validExact.has(exact)) return exact;

  const s = `${tradeRaw || ''} ${companyRaw || ''}`.toLowerCase();
  if (/garage\s*door|overhead\s*door|door\s*opener|torsion\s*spring|roll[\s-]*up|gate\s*operator/.test(s)) return 'garage_door';
  if (/small\s*engine|lawn\s*mower|zero[\s-]*turn|snow\s*blower|outdoor\s*power|liftgate|mobile\s*equipment/.test(s)) return 'small_engine';
  if (/appliance|washer|dryer\s*repair|dishwasher|oven\s*repair|sub[\s-]*zero/.test(s)) return 'appliance';
  if (/pest|termite|exterminat|mosquito|rodent|wildlife/.test(s)) return 'pest_control';
  if (/locksmith|lock\s*&\s*key|deadbolt|rekey|access\s*control|cctv|security/.test(s)) return 'locksmith';
  if (/fire\s*protection|fire\s*alarm|fire\s*sprinkler|extinguisher|hood\s*suppression|life\s*safety/.test(s)) return 'fire_protection';
  if (/chimney|fireplace|hearth|dryer\s*vent|duct\s*clean/.test(s)) return 'chimney';
  if (/irrigation|sprinkler|well\s*pump|pool\s*service|spa\s*repair/.test(s)) return 'irrigation';
  if (/roofing|roofer|roof\s*repair|gutter|siding/.test(s)) return 'roofing';
  if (/refrigeration|walk[\s-]*in\s*cooler|walk[\s-]*in\s*freezer|ice\s*machine|cold\s*storage/.test(s)) return 'refrigeration';
  if (/plumb|rooter|septic|sewer|drain|water\s*heater|backflow/.test(s)) return 'plumbing';
  if (/electric|panel\s*upgrade|rewire|breaker|generator|ev\s*charger/.test(s)) return 'electrical';
  if (/hvac|air\s*conditioning|heating|furnace|heat\s*pump|cooling|mechanical|a\/c|\bac\s*repair|boiler/.test(s)) return 'hvac';
  if (/handyman|facility\s*maintenance|property\s*maintenance|carpentry/.test(s)) return 'handyman';
  return 'hvac';
}

/**
 * Generates a personalized FieldZenPro Magic Link (?m=<base64url>)
 * 100% compatible with fieldzenpro.com/index.html, /try, SuperAdminController, and mobile/.
 */
function generateMagicLink(lead, baseUrl = process.env.FIELDZENPRO_BASE_URL || 'https://fieldzenpro.com') {
  const company = (lead.companyName || '').trim();
  const presetKey = resolveMagicPresetKey(lead.tradePreset || lead.trade, company);
  const payload = {
    company,
    contact: (lead.contactName || '').trim(),
    email: (lead.email || '').trim(),
    phone: (lead.phone || '').trim(),
    address: (lead.address || '').trim(),
    city: (lead.city || '').trim(),
    state: (lead.state || '').trim(),
    trade: presetKey
  };

  const token = Buffer.from(JSON.stringify(payload), 'utf8')
    .toString('base64')
    .replace(/=+$/, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  return `${baseUrl.replace(/\/$/, '')}/?m=${token}`;
}

function decodeMagicLink(urlOrToken) {
  let token = String(urlOrToken || '').trim();
  const match = token.match(/[?&]m=([^&#]+)/);
  if (match) token = decodeURIComponent(match[1]);
  let b64 = token.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
}

module.exports = { generateMagicLink, decodeMagicLink, resolveMagicPresetKey };
