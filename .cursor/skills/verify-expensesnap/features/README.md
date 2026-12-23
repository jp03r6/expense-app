# ExpenseSnap verification map

This directory is the maintained source for verifying what a person can do in ExpenseSnap. Read this index before driving, then use the matching feature file as the recipe.

## Baseline preconditions

- `scripts/launch.sh` printed `READY` and `scripts/doctor.sh` passed. The site is `http://127.0.0.1:5188`.
- Emulators are fresh: one user, `verify@example.test` / `correct-horse-9`, no receipts.
- Only drive an instance this run started. Ports 9099 and 8181 are hard-coded in the app, so there is no second instance.
- Open the app with `/?emulator`. Without it the app talks to the live project.

## Driving conventions

- One command per recipe: `node scripts/drive.mjs <feature> --viewport desktop|phone`.
- Desktop (1280x800) uses the header button `#btnAddReceiptHeader` and top tabs. Phone (Pixel 5) uses the bottom nav and the Home screen. Both are mapped in each file.
- Prefer element ids as written in the recipes. Tabs are `[data-tab=tab-receipts|tab-ledger|tab-pdf|tab-settings]:visible` (the page has a desktop and a phone copy, so always add `:visible`).
- Wait for the app to finish reading a file before typing. It fills the Notes box itself after a PDF is read.
- Make notes unique per receipt.

## Proof and skip reporting

- UI proof: a screenshot of the action and of the result.
- Data proof: read the same fact back from the Firestore or Auth emulator.
- Download proof: save the file, then read it with `pdfinfo` and `pdftotext`.
- Record the feature id and viewport with every artifact (the folder path does this).
- Report an unreachable path with the command tried and the unmet precondition. Do not report a skipped path as verified through a different one.

## Features

- [Sign in](./sign-in.md): wrong password, right password, who-am-I in Settings, staying signed in after reload. Also checks that Settings has no old device-to-device Sync section (removed in v32) and that the Settings Version label matches sw.js.
- [Add a receipt from a photo](./add-receipt-photo.md): choose an image, preview, fill the form, save, see it in the list and in Firestore.
- [Add a receipt from a PDF](./add-receipt-pdf.md): text PDF and image-only PDF, preview from pdf.js, save, stored in Firestore.
- [Make the expense report](./make-report.md): pick dates, preview, download the PDF report, check its contents.

## Not mapped yet

- Ledger exports (Copy for Excel, .xlsx, .csv).
- Backup export and restore.
- Edit, rotate and delete a receipt.
- Offline use and service-worker updates.
