# FieldZenPro 3-Agent Outbound Growth & Scale Engine

Built in native Node.js with formatted `.xlsx` Excel exports, incremental deduplicated US lead vaulting, personalized Magic Links (`https://fieldzenpro.com/?m=...`), strict daily deliverability caps, and instant founder reply alerts.

## Agents & Tools Included
1. **Agent 1 (`npm run agent1`) — Nationwide US SMB Contractor Lead Finder:**
   - Rotates automatically across **76 US metros × 8 core field-service trades** (`HVAC`, `Plumbing`, `Electrical`, `Mobile Small Engine / Equipment Repair`, `Commercial Refrigeration`, `Garage Door`, `Appliance Repair`, `Generator Service`) using `SERPER_API_KEY` (`serper.dev`, 2,500 free searches) or `GOOGLE_PLACES_API_KEY`, plus a free zero-key 24-metro OpenStreetMap US rotation.
   - Crawls websites in parallel (`CRAWL_CONCURRENCY=5`), strips `<style>`/`<script>` to eliminate CSS junk emails, verifies DNS `MX` records, builds each shop's **Personalized FieldZenPro Magic Link**, and **merges/deduplicates** new leads into `output/us_field_service_leads.xlsx` without overwriting previous runs or losing campaign progress.
   - Supports targeted runs: `node src/agent1-lead-finder.js --city "Dallas, TX" --trade "HVAC" --limit 100`.
2. **Agent 2 (`npm run agent2`) — Competitor-Churn & Social Complaint Scout:**
   - Scans contractor subreddits (`r/HVAC`, `r/Plumbing`, `r/electricians`, `r/smallbusiness`, `r/sweatystartup`, `r/landscaping`) & founder discussions for shops frustrated with Jobber, Housecall Pro, ServiceTitan, Workiz, and FieldEdge.
   - Scores intent (`0–100`), merges into `output/competitor_pain_leads.xlsx`, and drafts a personal human reply for manual sending (no auto-posting bots).
3. **Agent 3 (`npm run agent3`) — Magic-Link Email Sequencer, Follow-Up Engine & Reply Alerter:**
   - Runs a 4-step personalized sequence (`Day 0` -> `Day 3` -> `Day 7` -> `Day 14`) with strict per-calendar-day `MAX_DAILY_EMAILS` enforcement, human send pacing, and `--send-test <your@email.com>` verification.
   - Polls IMAP (`npm run agent3:check-replies`), **auto-pauses follow-ups the moment a prospect replies**, marks Excel `REPLIED — REPLY PERSONALLY`, and alerts you via Email / Slack / Telegram / Local Dashboard.
4. **Interactive Local Command Center (`npm run dashboard` -> `http://localhost:4789`) & Autopilot (`npm run autopilot`):**
   - Run agents with 1 click, filter by City/Trade, copy Reddit DMs, or leave `npm run autopilot` running to poll replies every 15 minutes and run daily weekday discovery + outreach automatically.
