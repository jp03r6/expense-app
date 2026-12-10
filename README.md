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

## Project structure

```
├── index.html                 # App shell (PWA)
├── manifest.json              # Home screen install
├── sw.js                      # Offline cache (bump APP_VERSION when releasing)
├── server.py / start.bat      # Local server
├── firebase.json              # Hosting and security headers
├── firestore.rules            # Per-account data rules
├── css/app.css
├── js/
│   ├── boot.js                # First-paint classes (phone home, sign-in, theme)
│   ├── app.js                 # UI
│   ├── store.js               # On-device database
│   ├── cloud-account.js       # Email sign-in and cloud copy
│   ├── firebase-config.js     # Optional device-to-device Sync (not in the UI)
│   ├── pdfjs-loader.js        # Loads PDF.js (an ES module) and sets window.pdfjsLib
│   ├── receipt-manager.js
│   ├── pdf-compiler.js
│   └── spreadsheet-helper.js
├── icons/icon.svg
└── vendor/                    # PDF, Excel, fonts, and QR libraries
```
