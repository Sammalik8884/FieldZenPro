'use strict';
const fs = require('fs');
const path = require('path');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');
const INPUT_CSV = path.join(OUTPUT_DIR, 'us_field_service_bounce_safe_leads.csv');

const WAVE1_CSV = path.join(OUTPUT_DIR, 'FZP_Wave1_Top2000_Instantly.csv');
const WAVE2_CSV = path.join(OUTPUT_DIR, 'FZP_Wave2_Core8500_Instantly.csv');
const WAVE3_CSV = path.join(OUTPUT_DIR, 'FZP_Wave3_Remaining_Instantly.csv');
const MASTER_CSV = path.join(OUTPUT_DIR, 'FZP_All_Cleaned_Master_Instantly.csv');

// High-confidence common US contractor/owner human first names so non-names like "offered@" or "service@" gracefully become "there"
const HUMAN_FIRST_NAMES = new Set([
  'aaron','abe','adam','adrian','al','alan','albert','alejandro','alex','alexander','alfred','ali','allan','allen','alvin','amanda','amber','amy','andre','andrea','andrew','andy','angel','angela','anthony','antonio','armando','arnold','art','arthur','ashley','austin',
  'barbara','barry','ben','benjamin','bernard','beth','bill','billy','blake','bob','bobby','brad','bradley','brandon','brenda','brent','brett','brian','bruce','bryan','bryant','byron',
  'caleb','calvin','cameron','carl','carlos','carol','carolyn','casey','catherine','cecil','cesar','chad','charles','charlie','chase','chester','chris','christian','christina','christine','christopher','chuck','cindy','clarence','clark','claude','clay','clayton','cliff','clifford','clint','clinton','clyde','cody','cole','colin','collin','connie','connor','corey','cory','COURTNEY'.toLowerCase(),'craig','curt','curtis','cynthia',
  'dale','dallas','damon','dan','dana','daniel','danny','darrell','darren','darryl','dave','david','dawn','dean','debbie','deborah','debra','dennis','derek','derrick','devin','devon','diana','diane','dick','diego','dominic','don','donald','donna','donnie','doug','douglas','drew','duane','dustin','dwayne','dwight','dylan',
  'earl','ed','eddie','edgar','eduardo','edward','edwin','eli','elias','elizabeth','ellen','elliot','elliott','elmer','emanuel','emily','emma','emmanuel','eric','erik','ernest','ernesto','ethan','eugene','evan','everett',
  'felix','fernando','floyd','francis','francisco','frank','frankie','franklin','fred','freddie','frederick',
  'gabe','gabriel','garrett','gary','gavin','gene','geoff','geoffrey','george','gerald','gerardo','gilbert','gina','glen','glenn','gordon','grace','grady','grant','greg','gregg','gregory','gus','guy',
  'hal','hank','harold','harry','harvey','heath','heather','hector','helen','henry','herbert','herman','holly','homer','howard','hugh','hunter',
  'ian','isaac','ivan','jack','jackie','jackson','jacob','jake','james','jamie','jan','jane','janet','jared','jason','javier','jay','jean','jeff','jeffery','jeffrey','jen','jennifer','jeremiah','jeremy','jerome','jerry','jesse','jessica','jesus','jill','jim','jimmie','jimmy','joan','joe','joel','joey','john','johnathan','johnnie','johnny','jon','jonathan','jonathon','jordan','jorge','jose','joseph','josh','joshua','juan','judy','julia','julian','julie','julio','justin',
  'karen','karl','kate','katherine','kathleen','kathy','katie','keith','kelly','ken','kennedy','kenneth','kenny','kent','kevin','kim','kimberly','kirk','kristen','kristin','kurt','kyle',
  'lance','larry','laura','lauren','lawrence','lee','leo','leon','leonard','leroy','les','leslie','lester','levi','lewis','liam','linda','lindsay','lisa','lloyd','logan','lonnie','lori','louis','lucas','luis','luke','lyle','lynn',
  'mack','manuel','marc','marco','marcos','marcus','margaret','maria','mario','marion','mark','marshall','martha','martin','marty','marvin','mary','mason','mathew','matt','matthew','maurice','max','megan','melissa','melvin','michael','michelle','miguel','mike','miles','milton','mitch','mitchell','mohammad','mohammed','monte','morgan','morris','muhammad',
  'nancy','nate','nathan','nathaniel','neal','neil','nelson','nicholas','nick','nicole','noah','noel','norm','norman',
  'oliver','omar','orlando','oscar','otis','owen',
  'pam','pamela','pat','patricia','patrick','paul','paula','pedro','perry','pete','peter','phil','philip','phillip','preston',
  'quentin','quinn',
  'rachel','rafael','ralph','ramon','randall','randy','raul','ray','raymond','rebecca','reed','reggie','reginald','rene','rex','ricardo','rich','richard','rick','rickey','ricky','rob','robbie','robert','roberto','robin','rocco','rocky','rod','rodger','rodney','roger','roland','roman','ron','ronald','ronnie','ross','roy','ruben','rudy','russ','russell','rusty','ruth','ryan',
  'salvador','sam','samantha','sammy','samuel','sandra','sandy','sara','sarah','saul','scott','sean','sergio','seth','shane','shannon','sharon','shaun','shawn','sheila','shelby','sheldon','sherry','sidney','simon','spencer','stacey','stacy','stan','stanley','stephanie','stephen','steve','steven','stewart','stuart','sue','susan','sylvester',
  'tammy','tanner','tara','taylor','ted','teddy','teresa','terrance','terrell','terry','theodore','theresa','thomas','tim','timmy','timothy','todd','tom','tommy','tony','tracey','tracy','travis','trent','trevor','troy','ty','tyler','tyrone',
  'usama',
  'valerie','van','vance','vanessa','vernon','vic','victor','victoria','vince','vincent','virgil','virginia',
  'wade','wallace','walt','walter','wanda','warren','wayne','wendell','wendy','wes','wesley','will','william','willie','wilson','wyatt',
  'zach','zachary','zane'
]);

const ROLE_PREFIXES_LOW_PRIORITY = new Set([
  'marketing','website','web','webmaster','careers','jobs','hr','recruiting','media','press','privacy','legal','compliance','noreply','no-reply','donotreply'
]);

const ROLE_PREFIXES_OPS = new Set([
  'service','services','dispatch','office','admin','owner','operations','ops','info','contact','hello','support','estimates','quotes','billing','scheduling'
]);

function parseCsvRows(raw) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\r') {
        // skip CR
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function escapeCsvCell(val) {
  const s = val == null ? '' : String(val);
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function capitalizeWord(w) {
  if (!w) return '';
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}

function cleanCompanyShortName(companyName) {
  if (!companyName) return 'your shop';
  let s = companyName.trim();
  s = s.replace(/^#\d+\s+/i, '');
  s = s.replace(/,?\s*\b(LLC\.?|L\.L\.C\.?|Inc\.?|Incorporated|Corp\.?|Corporation|Co\.?|Ltd\.?)\s*$/i, '');
  return s.trim() || companyName.trim();
}

function extractCleanFirstName(contactOwner, email, companyName) {
  const compLower = (companyName || '').toLowerCase();

  // 1. Check Contact / Owner if it wasn't auto-suffixed with " Team"
  if (contactOwner && !/\bteam\s*$/i.test(contactOwner.trim())) {
    const cleaned = contactOwner.trim().replace(/^(mr|mrs|ms|dr)\.?\s+/i, '');
    const firstToken = cleaned.split(/\s+/)[0].replace(/[^a-zA-Z]/g, '').toLowerCase();
    if (firstToken.length >= 2 && HUMAN_FIRST_NAMES.has(firstToken) && !compLower.startsWith(firstToken + ' ')) {
      return capitalizeWord(firstToken);
    }
    if (firstToken.length >= 2 && HUMAN_FIRST_NAMES.has(firstToken)) {
      return capitalizeWord(firstToken);
    }
  }

  // 2. Check Email local-part before @ (e.g., robert@..., tim.r@..., raul@...)
  if (email && email.includes('@')) {
    const local = email.split('@')[0].toLowerCase();
    if (!ROLE_PREFIXES_LOW_PRIORITY.has(local) && !ROLE_PREFIXES_OPS.has(local)) {
      const firstPart = local.split(/[._\-0-9]+/).filter(Boolean)[0] || '';
      if (firstPart.length >= 3 && HUMAN_FIRST_NAMES.has(firstPart)) {
        return capitalizeWord(firstPart);
      }
    }
  }

  return 'there';
}

function computePriorityScore(rec) {
  let score = 0;
  if (rec.emailTier === 'Grade A') score += 50;
  else if (rec.emailTier === 'Grade B') score += 25;

  score += Math.min(20, Math.round((Number(rec.emailScore) || 0) / 5));

  if (rec.detectedSoftware) {
    score += 45; // Confirmed paid competitor user (Jobber, Housecall Pro, ServiceTitan, Workiz, etc.)
  }

  if (rec.firstName !== 'there') {
    score += 35; // Verified personal human first-name inbox
  } else {
    const local = (rec.email.split('@')[0] || '').toLowerCase();
    if (ROLE_PREFIXES_LOW_PRIORITY.has(local)) score -= 30;
    else if (local === 'dispatch' || local === 'service' || local === 'office' || local === 'owner') score += 15;
  }

  if (/HVAC|Plumbing|Electrical|Refrigeration|Garage Door|Fire Protection|Mobile Equipment/i.test(rec.trade)) {
    score += 15;
  }

  if (rec.city && rec.state) score += 5;
  return score;
}

function writeCsvFile(filePath, headers, records) {
  const lines = [headers.join(',')];
  for (const r of records) {
    lines.push([
      r.email,
      r.firstName,
      r.companyName,
      r.companyShortName,
      r.city,
      r.state,
      r.trade,
      r.detectedSoftware,
      r.phone,
      r.website,
      r.magicLink,
      r.emailTier,
      r.emailScore,
      r.mailProvider,
      r.priorityScore
    ].map(escapeCsvCell).join(','));
  }
  fs.writeFileSync(filePath, lines.join('\n') + '\n', 'utf8');
}

function main() {
  if (!fs.existsSync(INPUT_CSV)) {
    throw new Error(`Input CSV not found: ${INPUT_CSV}`);
  }

  const raw = fs.readFileSync(INPUT_CSV, 'utf8');
  const rows = parseCsvRows(raw);
  if (rows.length < 2) {
    throw new Error('Input CSV has no lead rows.');
  }

  const seenEmails = new Set();
  const cleaned = [];
  let personalNameCount = 0;
  let competitorDetectedCount = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 16) continue;

    const companyName = (r[0] || '').trim();
    const contactOwner = (r[1] || '').trim();
    const email = (r[2] || '').trim().toLowerCase();
    const emailTier = (r[3] || '').trim();
    const emailScore = (r[4] || '').trim();
    const mailProvider = (r[5] || '').trim();
    const phone = (r[7] || '').trim();
    const city = (r[9] || '').trim();
    const state = (r[10] || '').trim();
    const trade = (r[12] || '').trim() || 'field service';
    const detectedSoftware = (r[13] || '').trim();
    const website = (r[14] || '').trim();
    const magicLink = (r[15] || '').trim();

    if (!email || !email.includes('@') || !companyName || !magicLink) continue;
    if (/^(noreply|no-reply|donotreply)@/i.test(email)) continue;
    if (seenEmails.has(email)) continue;
    seenEmails.add(email);

    const firstName = extractCleanFirstName(contactOwner, email, companyName);
    if (firstName !== 'there') personalNameCount++;
    if (detectedSoftware) competitorDetectedCount++;

    const rec = {
      email,
      firstName,
      companyName,
      companyShortName: cleanCompanyShortName(companyName),
      city,
      state,
      trade,
      detectedSoftware,
      phone,
      website,
      magicLink,
      emailTier,
      emailScore,
      mailProvider,
      priorityScore: 0
    };
    rec.priorityScore = computePriorityScore(rec);
    cleaned.push(rec);
  }

  // Sort highest conversion probability first
  cleaned.sort((a, b) => b.priorityScore - a.priorityScore || a.companyName.localeCompare(b.companyName));

  const headers = [
    'email',
    'first_name',
    'company_name',
    'company_short_name',
    'city',
    'state',
    'trade',
    'detected_software',
    'phone',
    'website',
    'magic_link',
    'email_tier',
    'email_score',
    'mail_provider',
    'priority_score'
  ];

  const wave1 = cleaned.slice(0, 2000);
  const wave2 = cleaned.slice(2000, 10500);
  const wave3 = cleaned.slice(10500);

  writeCsvFile(WAVE1_CSV, headers, wave1);
  writeCsvFile(WAVE2_CSV, headers, wave2);
  writeCsvFile(WAVE3_CSV, headers, wave3);
  writeCsvFile(MASTER_CSV, headers, cleaned);

  console.log('=== FieldZenPro Lead Cleaning & Wave Segmentation Complete ===');
  console.log(`Total Unique Bounce-Safe Leads : ${cleaned.length}`);
  console.log(`Verified Human First-Name Leads: ${personalNameCount} (remaining greet naturally as "Hi there,")`);
  console.log(`Detected Paid FSM Competitor   : ${competitorDetectedCount} (Jobber / Housecall Pro / ServiceTitan / etc.)`);
  console.log(`Wave 1 (Top 2,000 Highest ROI) : ${wave1.length} -> ${WAVE1_CSV}`);
  console.log(`Wave 2 (Core Trade Owners)     : ${wave2.length} -> ${WAVE2_CSV}`);
  console.log(`Wave 3 (Remaining Validated)   : ${wave3.length} -> ${WAVE3_CSV}`);
  console.log(`Master All-Leads Cleaned CSV   : ${cleaned.length} -> ${MASTER_CSV}`);
}

if (require.main === module) {
  main();
}

module.exports = { extractCleanFirstName, cleanCompanyShortName };
