/**
 * ExpenseSnap - PDF report screen: preview, page buttons, layouts, date range, Create PDF.
 *
 * These are methods of the ExpenseApp class from js/app.js, moved here to keep
 * each file about one screen. They are added to the class with
 * Object.assign(ExpenseApp.prototype, ...), so they work exactly as if they
 * were written inside the class. This file must load after js/app.js.
 */

Object.assign(ExpenseApp.prototype, {
  _revokePreviewObjectUrl() {
    if (this.previewObjectUrl) {
      URL.revokeObjectURL(this.previewObjectUrl);
      this.previewObjectUrl = null;
    }
  },

  _setPreviewUpdating(on) {
    const panel = document.getElementById('pdfPreviewPanel');
    if (panel) panel.classList.toggle('is-updating', !!on);
  },

  schedulePdfPreviewRefresh(immediate = false) {
    clearTimeout(this.previewDebounceTimer);
    this.previewDebounceTimer = null;
    if (immediate) {
      this.refreshPdfPreview();
      return;
    }
    // Debounce typing in name/department so we don't rebuild the PDF on every keystroke
    this.previewDebounceTimer = setTimeout(() => {
      this.previewDebounceTimer = null;
      this.refreshPdfPreview();
    }, 450);
  },

  async compileAndDownloadPdf() {
    const range = this._computeRange();
    const receipts = this._receiptsInRange(range);
    if (receipts.length === 0) {
      this.showToast(`No receipts dated ${range.label}. Pick another range.`, 'error');
      return;
    }

    try {
      this.showToast('Creating your PDF…', 'info');
      const addCover = document.getElementById('chkAddCover').checked;
      const submitterName = document.getElementById('pdfSubmitterName').value.trim();
      const department = document.getElementById('pdfDepartment').value.trim();

      const blob = await window.pdfCompiler.compileReportPdf(
        this._reportMetaForRange(range, submitterName, department),
        receipts,
        {
          layout: this.selectedLayout,
          addCover: addCover
        }
      );

      // Trigger download, e.g. Expense_Report_2026-10-01_to_2026-10-31.pdf
      const fileName = `Expense_Report_${range.from || 'start'}_to_${range.to || this._localISO(new Date())}.pdf`;

      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(link.href);

      this.showToast('PDF downloaded', 'success');
    } catch (err) {
      console.error(err);
      this.showToast('Could not create the PDF: ' + err.message, 'error');
    }
  },

  async refreshPdfPreview() {
    const requestId = ++this.previewRequestId;
    this._setPreviewUpdating(true);

    try {
      const range = this._computeRange();
      const receipts = this._receiptsInRange(range);
      if (receipts.length === 0) {
        if (requestId !== this.previewRequestId) return;
        this._revokePreviewObjectUrl();
        this.previewPdfDoc = null;
        // Stop any page still being drawn, so it can't paint over the cleared canvas
        this.previewDrawSeq = (this.previewDrawSeq || 0) + 1;
        await this._stopPreviewDraw();
        if (requestId !== this.previewRequestId) return;
        this.previewTotalPages = 1;
        this.previewCurrentPage = 1;
        const canvas = document.getElementById('pdfPreviewCanvas');
        if (canvas) {
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        const indicator = document.getElementById('previewPageIndicator');
        if (indicator) indicator.textContent = 'No receipts in this date range';
        document.getElementById('btnPrevPage').disabled = true;
        document.getElementById('btnNextPage').disabled = true;
        this._syncPhonePager();
        return;
      }

      const addCover = document.getElementById('chkAddCover').checked;
      const submitterName = document.getElementById('pdfSubmitterName').value.trim();
      const department = document.getElementById('pdfDepartment').value.trim();

      const blob = await window.pdfCompiler.compileReportPdf(
        this._reportMetaForRange(range, submitterName, department),
        receipts,
        {
          layout: this.selectedLayout,
          addCover: addCover
        }
      );

      // Latest-wins: ignore this result if a newer refresh has started
      if (requestId !== this.previewRequestId) return;

      // Preview is drawn onto a canvas from an ArrayBuffer, so there is
      // usually no object URL. Revoke any leftover URL just in case a
      // previous path created one.
      this._revokePreviewObjectUrl();

      const arrayBuffer = await blob.arrayBuffer();
      if (requestId !== this.previewRequestId) return;

      // Load into a local variable first. If a newer preview started while this
      // PDF was loading, throw this one away instead of replacing the newer one.
      const loadedPdfDoc = await window.pdfjsLib.getDocument({ data: arrayBuffer, isEvalSupported: false }).promise;
      if (requestId !== this.previewRequestId) {
        loadedPdfDoc.destroy();
        return;
      }
      this.previewPdfDoc = loadedPdfDoc;

      this.previewTotalPages = this.previewPdfDoc.numPages;
      this.previewCurrentPage = 1;

      await this.renderPreviewPage(1, requestId);
    } catch (err) {
      if (requestId === this.previewRequestId) {
        console.error('Preview error:', err);
      }
    } finally {
      if (requestId === this.previewRequestId) {
        this._setPreviewUpdating(false);
      }
    }
  },

  // Width available for the PDF page inside the grey preview box
  _previewAvailableWidth() {
    const panel = document.getElementById('pdfPreviewPanel');
    if (!panel || panel.clientWidth === 0) return 600;
    const cs = getComputedStyle(panel);
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    return Math.max(120, panel.clientWidth - pad);
  },

  // Re-fit the preview when the screen size or orientation changes (debounced)
  _watchPreviewSize() {
    const panel = document.getElementById('pdfPreviewPanel');
    if (!panel) return;
    const refit = () => {
      clearTimeout(this.previewResizeTimer);
      this.previewResizeTimer = setTimeout(() => {
        if (!this.previewPdfDoc || this.activeTab !== 'tab-pdf') return;
        if (Math.abs(this._previewAvailableWidth() - (this.previewRenderedWidth || 0)) < 2) return;
        this.renderPreviewPage(this.previewCurrentPage);
      }, 200);
    };
    if ('ResizeObserver' in window) {
      new ResizeObserver(refit).observe(panel);
    }
    window.addEventListener('resize', refit);
    window.addEventListener('orientationchange', refit);
  },

  // pdf.js can draw only one page at a time onto a canvas. If a second draw
  // starts on the preview canvas while the first is still running (quick Next
  // clicks, a resize while the report is rebuilding, receipts arriving from
  // the account), pdf.js throws "Cannot use the same canvas during multiple
  // render() operations" and the preview can show up upside down or mixed.
  // So every draw gets a number; a newer draw cancels the one in progress and
  // waits for it to stop, and a draw that is no longer the newest gives up.
  async renderPreviewPage(pageNum, requestId = this.previewRequestId) {
    if (!this.previewPdfDoc) return;
    if (requestId !== this.previewRequestId) return;

    const seq = this.previewDrawSeq = (this.previewDrawSeq || 0) + 1;
    const outdated = () => seq !== this.previewDrawSeq || requestId !== this.previewRequestId;

    // Stay inside the loaded PDF, so a page number left over from a longer
    // preview never asks for a page that does not exist.
    pageNum = Math.min(Math.max(1, pageNum || 1), this.previewPdfDoc.numPages);
    const page = await this.previewPdfDoc.getPage(pageNum);
    if (outdated()) return;

    // Take turns changing the canvas, so two draws never cancel-and-start at once
    const myTurn = this._previewDrawLock || Promise.resolve();
    let done;
    this._previewDrawLock = new Promise((resolve) => { done = resolve; });
    await myTurn;

    let task = null;
    try {
      if (outdated()) return;
      await this._stopPreviewDraw();
      if (outdated()) return;

      const canvas = document.getElementById('pdfPreviewCanvas');
      const ctx = canvas.getContext('2d');

      // Fit the whole page to the width of the preview box (never wider than
      // 1.2x the PDF's own size), keeping its shape. Draw at the screen's pixel
      // density so text stays sharp, then show it at the fitted CSS size.
      const base = page.getViewport({ scale: 1 });
      const fitScale = Math.min(1.2, this._previewAvailableWidth() / base.width);
      const cssWidth = Math.floor(base.width * fitScale);
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const viewport = page.getViewport({ scale: fitScale * dpr });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = cssWidth + 'px';
      canvas.style.height = 'auto'; // follows the width, keeping the page's shape
      this.previewRenderedWidth = this._previewAvailableWidth();

      task = page.render({
        canvasContext: ctx,
        viewport: viewport
      });
      this.previewDrawTask = task;
    } finally {
      done();
    }
    if (!task) return; // a newer draw took over while this one waited its turn

    try {
      await task.promise;
    } catch (err) {
      // Cancelled because a newer draw took over: that newer draw updates the page
      if (err && err.name === 'RenderingCancelledException') return;
      throw err;
    } finally {
      if (this.previewDrawTask === task) this.previewDrawTask = null;
    }

    if (outdated()) return;

    document.getElementById('previewPageIndicator').textContent = `Page ${pageNum} of ${this.previewTotalPages}`;
    document.getElementById('btnPrevPage').disabled = pageNum <= 1;
    document.getElementById('btnNextPage').disabled = pageNum >= this.previewTotalPages;
    this._syncPhonePager();
  },

  // Cancel the preview draw that is running, if any, and wait until it has stopped
  async _stopPreviewDraw() {
    const task = this.previewDrawTask;
    if (!task) return;
    this.previewDrawTask = null;
    try {
      task.cancel();
    } catch (e) {}
    try {
      await task.promise;
    } catch (e) {
      // Cancelled, or the old draw failed: either way it has stopped
    }
  },

  _bindDateRange() {
    const card = document.getElementById('dateRangeCard');
    if (!card) return;
    card.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-preset], [data-month]');
      if (!chip) return;
      if (chip.dataset.month) {
        this.dateRange = { preset: 'month', month: chip.dataset.month };
      } else {
        this.dateRange = { preset: chip.dataset.preset, month: null };
        if (chip.dataset.preset === 'custom') {
          const fromEl = document.getElementById('rangeFrom');
          const toEl = document.getElementById('rangeTo');
          // Start the custom range from the current choice so it's easy to adjust
          if (!fromEl.value && !toEl.value) {
            const today = new Date();
            fromEl.value = this._localISO(new Date(today.getFullYear(), today.getMonth(), 1));
            toEl.value = this._localISO(today);
          }
        }
      }
      this._onRangeChanged();
    });
    ['rangeFrom', 'rangeTo'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => this._onRangeChanged());
    });
  },

  // One range drives the summary, the Ledger and the PDF preview
  _onRangeChanged() {
    this.renderDateRange();
    this.renderLedgerTable();
    if (this.activeTab === 'tab-pdf') this.schedulePdfPreviewRefresh(true);
  },

  renderDateRange() {
    const card = document.getElementById('dateRangeCard');
    if (!card) return;
    const { preset, month } = this.dateRange;

    card.querySelectorAll('[data-preset]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.preset === preset));
    });

    // Month shortcuts: only months that actually have receipts, newest first
    const counts = new Map();
    this.allReceipts.forEach(r => {
      if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
        const ym = r.date.slice(0, 7);
        counts.set(ym, (counts.get(ym) || 0) + 1);
      }
    });
    const months = [...counts.keys()].sort().reverse();
    const monthsWrap = document.getElementById('rangeMonthsWrap');
    const monthsEl = document.getElementById('rangeMonths');
    monthsWrap.hidden = months.length === 0;
    monthsEl.innerHTML = months.map(ym => {
      const pressed = preset === 'month' && month === ym;
      return `<button type="button" class="range-chip range-chip-month" data-month="${this._escape(ym)}" aria-pressed="${pressed}">${this._escape(this._monthName(ym, 'short'))} <span class="range-chip-count">${counts.get(ym)}</span></button>`;
    }).join('');

    document.getElementById('rangeCustom').hidden = preset !== 'custom';

    // Count + total for the chosen range
    const range = this._computeRange();
    const inRange = this._receiptsInRange(range);
    const total = inRange.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
    const summary = document.getElementById('rangeSummary');
    const compileBtn = document.getElementById('btnCompilePdf');
    if (inRange.length === 0) {
      summary.className = 'range-summary is-empty';
      summary.innerHTML = `No receipts dated <strong>${this._escape(range.label)}</strong>.` +
        (months.length ? ' Pick a month above or another range.' : ' Add receipts on the Receipts tab first.');
      compileBtn.disabled = true;
    } else {
      summary.className = 'range-summary';
      summary.innerHTML = `<span class="range-summary-count">${inRange.length} ${inRange.length === 1 ? 'receipt' : 'receipts'}</span>` +
        `<span class="range-summary-total">$${total.toFixed(2)}</span>` +
        `<span class="range-summary-label">${this._escape(range.label)}</span>`;
      compileBtn.disabled = false;
    }
    this.renderPhoneRangeChips();
    this.renderPhonePdf();
  },

  // ---- Phone PDF: range chip, layout tiles, details sheet, Create PDF ----
  setupPhonePdf() {
    document.getElementById('mPdfTiles').addEventListener('click', (e) => {
      const tile = e.target.closest('[data-layout]');
      if (!tile) return;
      const radio = document.querySelector(`input[name="pdfLayout"][value="${tile.dataset.layout}"]`);
      if (radio && !radio.checked) {
        radio.checked = true;
        radio.dispatchEvent(new Event('change', { bubbles: true }));
      }
      this.renderPhonePdf();
    });
    const name = document.getElementById('mPdfName');
    const dept = document.getElementById('mPdfDept');
    const cover = document.getElementById('mPdfCover');
    document.getElementById('mPdfDetails').addEventListener('click', () => {
      name.value = document.getElementById('pdfSubmitterName').value;
      dept.value = document.getElementById('pdfDepartment').value;
      cover.checked = document.getElementById('chkAddCover').checked;
      this.openModal('modalPdfDetails');
    });
    // Copy into the laptop fields, so saving and the preview work the same
    [[name, 'pdfSubmitterName'], [dept, 'pdfDepartment']].forEach(([el, id]) => {
      el.addEventListener('input', () => {
        const target = document.getElementById(id);
        target.value = el.value;
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
        this.renderPhonePdf();
      });
    });
    cover.addEventListener('change', () => {
      const target = document.getElementById('chkAddCover');
      target.checked = cover.checked;
      target.dispatchEvent(new Event('change', { bubbles: true }));
      this.renderPhonePdf();
    });
    document.getElementById('mPdfCreate').addEventListener('click', () => document.getElementById('btnCompilePdf').click());
    document.getElementById('mPdfPrev').addEventListener('click', () => document.getElementById('btnPrevPage').click());
    document.getElementById('mPdfNext').addEventListener('click', () => document.getElementById('btnNextPage').click());
  },

  renderPhonePdf() {
    const createBtn = document.getElementById('mPdfCreate');
    if (!createBtn) return;
    const range = this._computeRange();
    const rows = this._receiptsInRange(range);
    const total = rows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
    createBtn.disabled = rows.length === 0;
    document.getElementById('mPdfCreateLabel').textContent = rows.length ? `Create PDF · ${this._money(total)}` : 'Create PDF';
    const layout = this.selectedLayout || 'full';
    document.querySelectorAll('#mPdfTiles [data-layout]').forEach(t =>
      t.setAttribute('aria-checked', String(t.dataset.layout === layout)));
    const who = (document.getElementById('pdfSubmitterName').value || '').trim();
    const dept = (document.getElementById('pdfDepartment').value || '').trim();
    const coverOn = document.getElementById('chkAddCover').checked;
    document.getElementById('mPdfWho').textContent = who || dept ? [who, dept].filter(Boolean).join(' · ') : 'Add your name';
    document.getElementById('mPdfWhoSub').textContent = `Name, department, cover sheet ${coverOn ? 'on' : 'off'}`;
  },

  // Mirror the laptop preview pager onto the phone pager
  _syncPhonePager() {
    const ind = document.getElementById('mPdfPageInd');
    if (!ind) return;
    ind.textContent = document.getElementById('previewPageIndicator').textContent;
    document.getElementById('mPdfPrev').disabled = document.getElementById('btnPrevPage').disabled;
    document.getElementById('mPdfNext').disabled = document.getElementById('btnNextPage').disabled;
    const n = this.previewPdfDoc ? this.previewTotalPages : 0;
    document.getElementById('mPdfPages').textContent = n ? `${n} ${n === 1 ? 'page' : 'pages'}` : '';
  },
});
