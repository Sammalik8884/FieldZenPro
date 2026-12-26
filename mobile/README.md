# FieldZenPro Mobile Application (Android Play Store & iOS — Expo React Native)

Built with the FieldZenPro High-Contrast Light Theme and 50+ Friendly Single-Screen Truck Simplicity, connected to `https://fieldzenpro.com/api`.

## Key Capabilities
1. Zero-friction instant trial + 2-step email OTP save: test immediately with preloaded stops, 3-tier quotes, 2-way SMS threads, and invoices.
2. Truck Simple View (Stops): List / By Day toggle, 0-signal Offline Mode queue, and oversized buttons (Call, 2-Way SMS, Directions, Start, Complete, Photos & Details).
3. Automated Google Review Requests: completing a stop automatically texts your Google Business Review link to the customer, with status pills and 1-tap resend.
4. Good / Better / Best Estimates (Quotes & SMS): create 3-option field quotes on 1 screen, text `https://fieldzenpro.com/estimate/{token}` for 1-tap customer approval, and convert approved tiers directly into active dispatch stops.
5. Two-Way Customer SMS: slide-up 2-way SMS chat from any stop card or the SMS Inbox, with 1-tap technician ETA templates and inbound customer replies.
6. Two-Way QuickBooks Online Sync & Native ACH / Card Billing: connect and sync Customers, Invoices, and Payments both ways (`FieldZenPro <-> QuickBooks Online`), pull QBO payments to reconcile open invoices, text ACH Bank & Card payment links (`https://fieldzenpro.com/pay/{token}`), and record ACH, Card, Check, or Cash payments.
7. Crew & Plans Parity: Add field crew members directly from Dispatch (defaulting role to `Technician`) and view aligned `$29.99 / $79.99 / $199.99` plans inside Billing, wrapped in FieldZenPro's signature floating rounded pill navigation header.
8. Google Play Store Ready: 1024x1024 app icon, adaptive icon, splash screen, Android App Bundle (`app-bundle` `.aab`), `versionCode: 3` (`v2.2.0`), and Play-Policy-compliant Android Photo Picker permissions (`READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO` explicitly blocked so Google Play Console accepts the bundle without Sensitive Media flags).

## Local Development & Verification
```bash
cd mobile
npm install
npm run typecheck
npx expo export --platform android
```

## Google Play Store Production Build (.AAB)
```bash
npm install -g eas-cli
eas login
cd mobile
eas build --platform android --profile production
eas submit --platform android --profile production
```
