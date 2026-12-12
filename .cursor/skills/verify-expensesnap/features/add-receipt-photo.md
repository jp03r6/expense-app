# Add a receipt from a photo

A signed-in person adds a receipt by choosing a photo, checks the preview, enters the amount and a note, saves, and sees the receipt in their list. It also reaches their account in Firestore.

## Sub-features

- `photo-preview` the chosen image shows in the add form.
- `photo-save` amount and note are saved.
- `photo-list` the receipt appears in the Receipts list.
- `photo-stored` Firestore holds the receipt and its file pieces.

## How to get to it (user POV)

- Desktop: header button **Add receipt** (`#btnAddReceiptHeader`), then the file input `#fileInput`.
- Phone: bottom nav **Home** (`#navHome`), then **Upload** (`#phUpload`), then **Choose photo** (`#phPickGallery`, which opens the system file chooser).
- Not driven: the **Snap a receipt** camera button (`#phSnap`, `capture=environment`). Headless Chromium has no camera.

## Driving it with drive.mjs

Preconditions:

- Launch and doctor passed. Signed in as the test user (the script does this).
- Command: `node scripts/drive.mjs add-receipt-photo --viewport desktop` (or `phone`).
- Fixture `lunch-receipt.png` is generated into the run folder.

- **Open and choose.** Desktop: click `#btnAddReceiptHeader`, `setInputFiles('#fileInput', png)`. Phone: click `#navHome`, `#phUpload`, then click `#phPickGallery` while waiting for the file chooser and set the file.
- **Preview.** `#uploadPreviewImg` gets a `data:` src and a non-zero size, and drawing it to a canvas shows dark pixels (not a blank image).
- **Fill.** `#inputAmount` = `16.95`, `#inputNotes` = `Corner Cafe lunch <viewport>-<n>`. Screenshot `NN-photo-filled.png`.
- **Save.** Click `#btnSaveReceipt`. A toast says `Receipt saved`.
- **List.** Click the visible `[data-tab=tab-receipts]`. A visible element has the note text. Screenshot `NN-photo-in-list.png`.
- **Second view.** GET `/v1/projects/demo-expensesnap/databases/(default)/documents/users/<uid>/receipts` on `:8181` with `Authorization: Bearer owner`. A document has the note and `amount` 16.95. The count went up by exactly one. `.../receipts/<id>/chunks` has at least one document (the photo itself).

## Gotchas

- The phone and desktop pages both exist in the DOM. Use `:visible`.
- The receipt syncs to Firestore a moment after the save. Poll for it (the script waits up to 20 s) instead of reading once.
- The camera path and real photo EXIF/rotation are unverified.
