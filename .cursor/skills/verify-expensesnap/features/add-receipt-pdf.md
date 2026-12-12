# Add a receipt from a PDF

A signed-in person adds a receipt by choosing a PDF (for example an emailed Uber receipt). The app draws the PDF's first page with pdf.js, the person adds the amount and a note, and saves. Two kinds matter: a text PDF and an image-only (scanned) PDF.

## Sub-features

- `pdf-text` a text PDF (two pages) previews and saves.
- `pdf-scanned` an image-only PDF previews and saves.
- `pdf-engine` pdf.js is the pinned version, 4.10.38, loaded through `js/pdfjs-loader.js`.
- `pdf-stored` Firestore holds the receipt and its PDF pieces.

## How to get to it (user POV)

- Desktop: **Add receipt** (`#btnAddReceiptHeader`), then the file input `#fileInput` accepts PDFs.
- Phone: **Home** (`#navHome`), **Upload** (`#phUpload`), **Choose PDF** (`#phPickPdf`, opens the file chooser).

## Driving it with drive.mjs

Preconditions:

- Launch and doctor passed. Signed in as the test user (the script does this).
- Command: `node scripts/drive.mjs add-receipt-pdf --viewport phone` (or `desktop`).
- Fixtures `uber-receipt-text.pdf` and `scanned-receipt-image.pdf` are generated into the run folder.

- **Open and choose.** As in the photo recipe, but on phone click `#phPickPdf`.
- **Preview.** `#uploadPreviewImg` has a `data:` src and dark pixels. This is pdf.js rendering page 1 to an image.
- **Wait for the app.** After a PDF is read the app fills `#inputNotes` itself (for example `Digital PDF (2 pages)`). Wait until it is non-empty, then replace it.
- **Fill and save.** `#inputAmount` = `37.75`, `#inputNotes` = unique note, click `#btnSaveReceipt`. The note shows in the Receipts list with a **PDF** badge. Screenshots `NN-pdf-filled.png`, `NN-pdf-in-list.png`.
- **Engine.** `window.pdfjsLib.version === '4.10.38'`.
- **Second view.** Firestore `users/<uid>/receipts` has the document (note and amount) and its `chunks` subcollection has pieces. A PDF has more pieces than a photo (it stores the original bytes too).

## Gotchas

- Typing before the app finishes reading the PDF loses your note. That was a real failure while building this recipe.
- The scanned sample has no text layer. The app still labels it `Digital PDF (1 page)`. This is how v28 behaves, not something the recipe asserts.
- Password-protected, huge (over 9 MB) and corrupt PDFs are not covered.
