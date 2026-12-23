# ExpenseSnap

A lightweight web app for capturing receipt photos and PDFs, then compiling them into one PDF report and a spreadsheet for your employer.

Use it on your phone or laptop: https://expensesnap-jp.web.app

## Sign in

ExpenseSnap is sign-in only. Accounts are by invitation — there is no Create account button, and you can't use the app while signed out.

To add a new account: Firebase console → Authentication → Users → Add user. That person can then sign in on any phone or laptop.

Receipts stay in that account (Cloud Firestore under `users/{uid}/`) and show up on every device signed in to it, including offline (changes upload when you're back online).

## Local development

On a laptop, double-click `start.bat` (or run `python server.py`) and open http://localhost:8080. Sign-in works there because localhost is allowed on the Firebase API key.

To test against the emulators instead of the live project:

```
npx firebase-tools emulators:start --only auth,firestore --project demo-expensesnap
```

Then open the app with `?emulator` on localhost (for example `http://127.0.0.1:8080/?emulator`).

## API key

The browser API key is restricted to these HTTP referrers:

- `https://expensesnap-jp.web.app/*`
- `https://expensesnap-jp.firebaseapp.com/*`
- `http://localhost/*`

Sign-in on any other address will fail. A Firebase Hosting preview channel URL must be added by its exact address before you can sign in there. A phone opened via a Wi-Fi address such as `http://192.168.1.x:8080` will also fail until that origin is added.

## Features

- **Capture**: phone camera, photo files (JPG, PNG, HEIC), or a PDF (for example an Uber receipt).
- **Enhance**: one-click contrast boost for faded thermal slips, and 90° rotate.
- **PDF report**: full page, 2 per page, or 4 per page. Optional cover sheet with a Notes column (one row per receipt), your name, department, and the total.
- **Spreadsheet**: copy for Excel, download `.xlsx`, or download CSV.
- **Backup**: export or restore everything to a JSON file.
- **Account sync**: signed-in devices share the same receipts through your Firebase account.

The older device-to-device Sync, which sent receipts through a free public relay and paired devices with a QR code, was removed in v32. Devices now sync only through the signed-in account.

## Project structure

```
├── index.html                 # App shell (PWA)
├── manifest.json              # Home screen install
├── sw.js                      # Offline cache (bump APP_VERSION when releasing)
├── server.py / start.bat      # Local server
├── firebase.json              # Hosting and security headers
├── firestore.rules            # Per-account data rules
├── css/                       # Styles, split by screen (loaded in this order, theme.css last)
│   ├── base.css               # Tokens, buttons, header, layout, tabs
│   ├── receipts.css           # Receipts screen
│   ├── ledger.css             # Ledger screen
│   ├── pdf-report.css         # PDF report screen
│   ├── toggle-switch.css      # On/off switch style (Dark mode, PDF cover)
│   ├── date-range.css         # Date range picker (Ledger and PDF)
│   ├── modals.css             # Modals, upload, toasts, navigation
│   ├── responsive.css         # Phones and small tablets
│   ├── dark-mode.css          # Dark mode
│   ├── motion-and-switch-dark.css # Reduced motion, dark-mode switch color
│   ├── phone-home.css         # Phone home screen
│   ├── phone-tabs.css         # Shared phone layout, bottom bar, sheets
│   ├── phone-tab-receipts.css # Phone Receipts tab and detail sheet
│   ├── phone-tab-ledger.css   # Phone Ledger tab
│   ├── phone-tab-pdf.css      # Phone PDF tab
│   ├── phone-tab-sheets.css   # Fields in phone sheets, range presets
│   ├── phone-tab-settings.css # Phone Settings, sign-in panel
│   └── theme.css              # Julio style layer (must stay last)
├── js/
│   ├── boot.js                # First-paint classes (phone home, sign-in, theme)
│   ├── vendor-loader.js       # Loads pdf-lib and Excel libraries only when needed
│   ├── app.js                 # UI core: startup, theme, events, tabs, modals, backup, helpers
│   ├── app-account.js         # Account panel
│   ├── app-phone.js           # Phone home, phone tabs, phone Settings
│   ├── app-receipts.js        # Receipts screen
│   ├── app-ledger.js          # Ledger screen
│   ├── app-pdf-report.js      # PDF report screen
│   ├── store.js               # On-device database
│   ├── cloud-account.js       # Email sign-in and cloud copy
│   ├── pdfjs-loader.js        # Loads PDF.js (an ES module) and sets window.pdfjsLib
│   ├── receipt-manager.js
│   ├── pdf-compiler.js
│   └── spreadsheet-helper.js
├── icons/                       # Receipt-scan tab and home-screen icons
└── vendor/                    # PDF, Excel, and font libraries
```

## How the code is organized

`js/app.js` holds the `ExpenseApp` class with the shared pieces. The screen files
(`js/app-*.js`) add that screen's methods to the same class with
`Object.assign(ExpenseApp.prototype, { ... })`. They must load after `js/app.js`,
which is the order in `index.html`. A method in any of these files can call
`this.otherMethod()` exactly as before.

The CSS files are `css/app.css` cut into pieces, in the same order. Later files
override earlier ones, so keep the order of the `<link>` tags in `index.html`,
with `theme.css` last.

When you add a file, also add it to `ASSETS_TO_CACHE` in `sw.js` and bump
`APP_VERSION` there and the `?v=` numbers in `index.html`.
