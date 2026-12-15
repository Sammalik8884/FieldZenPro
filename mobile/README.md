# FieldZenPro Mobile Application (iOS & Android — Expo React Native)

Built with the **Design 10 High-Contrast Light Theme** and **50+ Friendly Single-Screen Truck Simplicity**, sharing the live `https://fieldzenpro.com/api` multi-tenant backend. It mirrors the current web product.

## What it does
1. **Zero-friction instant trial + email-only 2-step save:** open a preloaded truck workspace with no signup wall. When you save, we only ask for your **email** and a 6-digit code; everything else is collected later.
2. **Truck Simple View (Stops tab):** one compact header, List / By Day toggle, and big buttons (Call, Directions, Start, Complete, Photos & Details). All five sit on one row on tablets and landscape; tidy 2-column grid on phones.
3. **Weekly Dispatch Board (Dispatch tab):** Week Board with Unsched / Mon–Sat day pills, stop order `#1, #2…` with Up/Down reordering, 1-tap day and technician assignment, **Build Week** auto-router (flags outlier stops onto their own day), and *Not Done → Priority* pushback.
4. **Billing tab:** invoices with Mark Paid and Share Receipt, **Export Weekly Invoices**, a **Weekly CSV** report with **Export QuickBooks CSV**, and the Chase List. Completing a stop creates its invoice.
5. **Hidden modules stay hidden:** Quotes, Contracts, Inventory, Procurement, Assets, Checklists and Payroll are off unless the Super Admin enables them for that company (the Checklist section of the job sheet follows this too).
6. **Role aware:** technician accounts only see Stops (and fall back to their own jobs when the full job list is not permitted); office roles also get Dispatch, Billing and Muse AI.
7. **Multi-company sign-in + Forgot password:** pick a workspace when an email belongs to more than one company.
8. **Magic Link deep links:** `fieldzenpro://try?m=…` or `?company=…&contact=…` preloads the prospect's business name.
9. **Offline dead-zone queue:** updates, completions, Not Done and paid marks queue in `AsyncStorage` and sync when signal returns.
10. **Muse AI copilot:** plain-English dispatch, create-job and "Build my week" commands.
11. **Daily engagement analytics:** instant-trial taps and time on screen are recorded per day and appear in the Super Admin **Daily engagement & clicks** panel (source: Instant Trial).

## Quick Commands
```bash
cd mobile
npm install
npm run typecheck
npx expo start
```
