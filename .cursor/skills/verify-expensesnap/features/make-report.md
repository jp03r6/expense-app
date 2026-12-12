# Make the expense report

A signed-in person with receipts opens the PDF report tab, picks the dates, previews the report, and downloads one PDF: a summary table followed by every receipt in order.

## Sub-features

- `report-range` choose the date range (**Last 90 days**).
- `report-preview` the preview shows the report's first page.
- `report-download` the Create PDF button downloads a real PDF.
- `report-contents` the PDF lists this run's receipts with notes and amounts.

## How to get to it (user POV)

- Desktop: tab **PDF report** (`[data-tab=tab-pdf]`), name field `#pdfSubmitterName`, button `#btnCompilePdf`, preview canvas `#pdfPreviewCanvas`.
- Phone: bottom nav **PDF** (`[data-tab=tab-pdf]`), button `#mPdfCreate`, preview inside `#mPdfPreviewSlot`. Name and department live in the **Add your name** sheet (`#mPdfDetails`), not driven.

## Driving it with drive.mjs

Preconditions:

- Launch and doctor passed. The script adds its own two receipts first (one photo, one PDF), through the real add flow.
- Command: `node scripts/drive.mjs make-report --viewport desktop` (or `phone`).

- **Add receipts.** Run the photo and PDF recipes (a photo and a text PDF).
- **Range.** Click the visible `[data-tab=tab-pdf]`. If `.range-chip[data-preset=last_90]:visible` exists, click it. Desktop: fill `#pdfSubmitterName` with `Verify Tester`.
- **Preview.** The preview canvas has non-zero size and more than 500 dark pixels. Screenshot `NN-pdf-tab-preview.png`.
- **Download.** Click the create button and wait for the browser download. Save it as `report.pdf`.
- **Contents.** `pdfinfo` reports at least 2 pages. `pdftotext` output contains both unique notes, `16.95` and `37.75`. `report-page-01.png` is page 1 rendered for a human to look at.

## Gotchas

- Fresh emulator means only this run's receipts exist. On a reused emulator the report also lists old receipts, so the page count changes. The checks look for this run's notes, not a fixed page count.
- The report's page count is not asserted. It grows with receipts.
- Layout choices (2 or 4 per page), cover sheet and department are not driven.
- Ledger exports (`#btnExportXlsx`, `#btnExportCsv`) are a separate, unmapped feature.
