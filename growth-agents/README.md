# FieldZenPro 3-Agent Outbound Growth & Revenue Engine

Built in native Node.js (`v24`) with formatted `.xlsx` Excel exports, personalized Magic Links (`https://fieldzenpro.com/?m=...`), deliverability safeguards, and instant founder reply alerts.

## Agents Included
1. **Agent 1 (`npm run agent1`) — US SMB Field Service Lead Finder & Enricher:**
   - Discovers US small-to-mid contractors via OpenStreetMap US Overpass + seed/target domains (+ optional `SERPER_API_KEY` / `GOOGLE_PLACES_API_KEY` for 10,000+ leads across all 50 states).
   - Crawls business websites with `<style>`/`<script>` stripping (zero CSS font-author false-positive emails), verifies DNS `MX` records, extracts phone/address/trade, generates each business's **Personalized FieldZenPro Magic Link**, and exports `output/us_field_service_leads.xlsx` (including the `Acumen Benchmark Proof` audit tab).
2. **Agent 2 (`npm run agent2`) — Competitor-Churn & Social Complaint Scout:**
   - Scans public Reddit & founder discussions for contractors frustrated with Jobber, Housecall Pro, ServiceTitan, Workiz, and FieldEdge.
   - Scores intent (`0–100`) and writes a tailored, empathetic human DM/reply into `output/competitor_pain_leads.xlsx` for **manual personal sending** (no auto-posting bots).
3. **Agent 3 (`npm run agent3`) — Magic-Link Email Sequencer, Follow-Up Engine & Reply Alerter:**
   - Runs a 4-step personalized sequence (Day 0 Magic Link -> Day 3 Truck Simplicity -> Day 7 Custom Workflow -> Day 14 Close-out) with daily caps & MX checks.
   - Polls IMAP (`npm run agent3:check-replies`), **auto-pauses follow-ups the moment a prospect replies**, marks Excel `REPLIED — REPLY PERSONALLY`, and alerts you via Email / Slack / Telegram / Local Dashboard (`npm run dashboard`).
