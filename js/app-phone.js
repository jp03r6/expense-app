/**
 * ExpenseSnap - Phone layouts: home screen, phone tabs, phone Settings, range sheet.
 *
 * These are methods of the ExpenseApp class from js/app.js, moved here to keep
 * each file about one screen. They are added to the class with
 * Object.assign(ExpenseApp.prototype, ...), so they work exactly as if they
 * were written inside the class. This file must load after js/app.js.
 */

Object.assign(ExpenseApp.prototype, {
  // ---------- Phone home (quick capture) ----------
  // Phones (narrow or touch screen) open here every time; laptops never do.
  isPhone() {
    return !!(window.matchMedia && window.matchMedia(PHONE_QUERY).matches);
  },

  setupPhoneHome() {
    const root = document.documentElement;
    const mq = window.matchMedia ? window.matchMedia(PHONE_QUERY) : null;
    if (mq && mq.addEventListener) {
      mq.addEventListener('change', () => {
        root.classList.toggle('is-phone', mq.matches);
        if (!mq.matches) root.classList.remove('show-home');
        this.applyPhoneLayout();
      });
    }
    // index.html already added these before the first paint; keep them in sync.
    root.classList.toggle('is-phone', this.isPhone());
    if (this.isPhone()) this.showPhoneHome();

    const cam = document.getElementById('phCameraInput');
    const gallery = document.getElementById('phGalleryInput');
    const pdf = document.getElementById('phPdfInput');
    document.getElementById('phSnap').addEventListener('click', () => cam.click());
    // "Upload photo or PDF" asks which: the photo gallery or a PDF from Files.
    // Each picker is opened right inside the tap so the browser allows it.
    document.getElementById('phUpload').addEventListener('click', () => this.openModal('modalUploadChoice'));
    document.getElementById('phPickGallery').addEventListener('click', () => {
      gallery.click();
      this.closeModal('modalUploadChoice');
    });
    document.getElementById('phPickPdf').addEventListener('click', () => {
      pdf.click();
      this.closeModal('modalUploadChoice');
    });
    // Photos and PDFs both go through the same add form (PDFs use the PDF path)
    [cam, gallery, pdf].forEach(input => {
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        this.openAddModal();
        await this.handleFileUpload(file);
      });
    });
    document.getElementById('navHome').addEventListener('click', () => this.showPhoneHome());
    this.setupPhoneTabs();
    this.setupPhoneReceipts();
    this.setupPhoneLedger();
    this.setupPhonePdf();
  },

  // ---- Phone versions of Receipts, Ledger, PDF and Settings ----
  // These are extra phone-only blocks (.m-only). They call the same code as
  // the laptop controls, so saving, exports and the PDF work exactly the same.
  setupPhoneTabs() {
    const themeToggle = document.getElementById('mThemeToggle');
    themeToggle.checked = document.documentElement.getAttribute('data-theme') === 'dark';
    themeToggle.addEventListener('change', () => {
      const next = themeToggle.checked ? 'dark' : 'light';
      this.applyTheme(next);
      localStorage.setItem('expensesnap_theme', next);
    });
    document.querySelectorAll('.js-demo-receipts').forEach(btn =>
      btn.addEventListener('click', () => this.loadSampleReceipts()));
    this.setupPhoneSettings();

    // Range chip rows (Ledger and PDF): the first chip opens the range sheet,
    // the month chips are one-tap shortcuts.
    document.addEventListener('click', (e) => {
      if (e.target.closest('.js-range-chips .js-change-dates')) {
        this.openCustomRange();
        return;
      }
      const chip = e.target.closest('.js-range-chips [data-preset], .js-range-chips [data-month]');
      if (!chip) return;
      // Run the laptop card's own buttons, so the phone filters exactly the same way
      const card = document.getElementById('dateRangeCard');
      if (chip.dataset.preset) {
        const btn = card.querySelector(`[data-preset="${chip.dataset.preset}"]`);
        if (btn) btn.click();
      } else if (chip.dataset.month) {
        const btn = card.querySelector(`[data-month="${chip.dataset.month}"]`);
        if (btn) btn.click();
        else { this.dateRange = { preset: 'month', month: chip.dataset.month }; this._onRangeChanged(); }
      }
    });
    // Editing From/To in the sheet counts as applying a custom range
    ['rangeFrom', 'rangeTo'].forEach(id => document.getElementById(id).addEventListener('change', () => {
      if (this._customSheet) this._customSheet.edited = true;
    }));
    this.applyPhoneLayout();
  },

  // "Change dates": open the From/To sheet starting from the range shown now.
  // If the sheet is closed without changing the dates, the previous choice
  // (preset or month) comes back, so nothing changes by just looking.
  openCustomRange() {
    const prev = { ...this.dateRange };
    if (prev.preset !== 'custom') {
      const r = this._computeRange();
      const today = this._localISO(new Date());
      document.getElementById('rangeFrom').value = r.from || today;
      document.getElementById('rangeTo').value = r.to || today;
    }
    this._customSheet = { prev, edited: false };
    const btn = document.querySelector('#dateRangeCard [data-preset="custom"]');
    if (btn) btn.click();
    this.openRangeSheet();
  },

  _onRangeSheetClosed() {
    const sheet = this._customSheet;
    this._customSheet = null;
    if (sheet && !sheet.edited && sheet.prev.preset !== 'custom' && this.dateRange.preset === 'custom') {
      this.dateRange = sheet.prev;
      this._onRangeChanged();
    }
  },

  // ---- Phone Settings: My details, Data and About rows ----
  // My details write straight into the PDF fields (same saving and preview
  // refresh as typing there); Data rows press the existing backup controls.
  setupPhoneSettings() {
    const pairs = [['mSetName', 'pdfSubmitterName'], ['mSetDept', 'pdfDepartment']];
    pairs.forEach(([phoneId, deskId]) => {
      if (!document.getElementById(phoneId)) return;
      document.getElementById(phoneId).addEventListener('input', (e) => {
        const target = document.getElementById(deskId);
        target.value = e.target.value;
        target.dispatchEvent(new Event('input', { bubbles: true }));
        this.renderPhonePdf();
      });
    });
    if (document.getElementById('mSetCover')) document.getElementById('mSetCover').addEventListener('change', (e) => {
      const target = document.getElementById('chkAddCover');
      target.checked = e.target.checked;
      target.dispatchEvent(new Event('change', { bubbles: true }));
      this.renderPhonePdf();
    });
    document.getElementById('mSetExport').addEventListener('click', () => document.getElementById('btnExportBackup').click());
    document.getElementById('mSetRestore').addEventListener('click', () => document.getElementById('inputRestoreBackup').click());
    this.renderPhoneSettings();
  },

  // Fill My details from the PDF fields (they may have changed on the PDF tab)
  renderPhoneSettings() {
    const name = document.getElementById('mSetName');
    if (!name) return;
    name.value = document.getElementById('pdfSubmitterName').value;
    document.getElementById('mSetDept').value = document.getElementById('pdfDepartment').value;
    document.getElementById('mSetCover').checked = document.getElementById('chkAddCover').checked;
  },

  // Moves shared pieces between the laptop and phone layouts when the
  // phone rule starts or stops matching.
  applyPhoneLayout() {
    const phone = document.documentElement.classList.contains('is-phone');
    // Account panel: phone Settings card on phones, laptop Account box otherwise
    const accountPanel = document.getElementById('accountPanel');
    const accountPhone = document.getElementById('mAccountSlot');
    const accountDesk = document.getElementById('accountDeskHome');
    if (accountPanel && accountPhone && accountDesk) {
      const target = phone ? accountPhone : accountDesk;
      if (accountPanel.parentElement !== target) target.appendChild(accountPanel);
    }
    // Sync controls: the real switch row and pairing area live in the phone
    // Settings card on phones, and in the laptop's Sync box otherwise.
    const syncRow = document.querySelector('label.sync-toggle-row[for="toggleSync"]');
    const pairing = document.getElementById('syncPairingArea');
    const syncPhone = document.getElementById('mSyncSlot');
    const syncDesk = document.getElementById('syncDeskHome');
    if (syncRow && pairing && syncPhone && syncDesk) {
      const target = phone ? syncPhone : syncDesk;
      if (syncRow.parentElement !== target) { target.appendChild(syncRow); target.appendChild(pairing); }
    }
    const preview = document.getElementById('pdfPreviewPanel');
    const phoneSlot = document.getElementById('mPdfPreviewSlot');
    const deskSlot = document.getElementById('pdfPreviewHome');
    if (preview && phoneSlot && deskSlot) {
      const target = phone ? phoneSlot : deskSlot;
      if (preview.parentElement !== target) target.appendChild(preview);
    }
    if (!phone) {
      // Put the range card back into the open laptop tab
      const slot = document.querySelector(`[data-range-slot="${this.activeTab}"]`);
      const rangeCard = document.getElementById('dateRangeCard');
      if (slot && rangeCard && rangeCard.parentElement !== slot) slot.appendChild(rangeCard);
    }
  },

  openRangeSheet() {
    const rangeCard = document.getElementById('dateRangeCard');
    const slot = document.getElementById('rangeSheetSlot');
    if (rangeCard && slot && rangeCard.parentElement !== slot) slot.appendChild(rangeCard);
    this.openModal('modalRange');
  },

  _rangeChipLabel() {
    const { preset, month } = this.dateRange;
    const names = { this_month: 'This month', last_month: 'Last month', last_90: 'Last 90 days' };
    if (names[preset]) return names[preset];
    if (preset === 'month' && month) return this._monthName(month, 'short');
    return this._computeRange().label;
  },

  // Presets are visible right on the tab (no sheet needed): This month,
  // Last month, Last 90 days, Custom; then the months that have receipts.
  renderPhoneRangeChips() {
    const rows = document.querySelectorAll('.js-range-chips');
    if (!rows.length) return;
    const range = this._computeRange();
    const n = this._receiptsInRange(range).length;
    const counts = new Map();
    this.allReceipts.forEach(r => {
      if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
        const ym = r.date.slice(0, 7);
        counts.set(ym, (counts.get(ym) || 0) + 1);
      }
    });
    const { preset, month } = this.dateRange;
    // Custom has no chip: the range line's "Change dates" link sets it, and
    // then no preset chip is highlighted.
    const presets = [['this_month', 'This month'], ['last_month', 'Last month'], ['last_90', 'Last 90 days']];
    const presetHtml = presets.map(([key, label]) =>
      `<button type="button" class="mt-chip" data-preset="${key}" aria-pressed="${preset === key}"><span>${label}</span></button>`).join('');
    const months = [...counts.keys()].sort().reverse().slice(0, 3);
    const monthHtml = months.map(ym => {
      const on = preset === 'month' && month === ym;
      return `<button type="button" class="mt-chip" data-month="${this._escape(ym)}" aria-pressed="${on}"><span>${this._escape(this._monthName(ym, 'short'))}</span><span class="n">${counts.get(ym)}</span></button>`;
    }).join('');
    // One line, always shown: the exact dates, how many receipts, and Change dates
    const dates = range.from && range.to ? this._rangeLabel(range.from, range.to) : range.label;
    const rangeLine = `<div class="mt-range-line"><span class="mt-range-text"><span class="js-range-dates">${this._escape(dates)}</span> · <span class="js-range-count">${n} ${n === 1 ? 'receipt' : 'receipts'}</span></span><button type="button" class="mt-link js-change-dates" aria-haspopup="dialog">Change dates</button></div>`;
    rows.forEach(row => {
      row.innerHTML =
        `<div class="mt-chips" role="group" aria-label="Date range">${presetHtml}</div>` +
        (monthHtml ? `<div class="mt-chips mt-chips-months" role="group" aria-label="Months with receipts">${monthHtml}</div>` : '') +
        rangeLine;
    });
  },

  showPhoneHome() {
    document.documentElement.classList.add('show-home');
    // Bottom bar: Home is the active tab while home is showing
    document.querySelectorAll('.mobile-nav-bar .mobile-nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.id === 'navHome');
    });
    this.renderPhoneHome();
    window.scrollTo(0, 0);
  },

  showFullApp(tabId = 'tab-receipts') {
    document.documentElement.classList.remove('show-home');
    const home = document.getElementById('navHome');
    if (home) home.classList.remove('active');
    this.switchTab(tabId);
    window.scrollTo(0, 0);
  },

  renderPhoneHome() {
    const label = document.getElementById('phMonthLabel');
    if (!label) return;
    const receipts = this.currentReceipts || [];
    const now = new Date();
    const monthPrefix = this._localISO(now).slice(0, 7); // YYYY-MM, local time
    const inMonth = receipts.filter(r => String(r.date || '').slice(0, 7) === monthPrefix);
    const total = inMonth.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
    const monthName = now.toLocaleDateString('en-US', { month: 'long' });
    label.textContent = `${monthName} so far · ${inMonth.length} ${inMonth.length === 1 ? 'receipt' : 'receipts'}`;
    document.getElementById('phMonthTotal').textContent = this._money(total);

    const list = document.getElementById('phRecentList');
    const empty = document.getElementById('phRecentEmpty');
    list.innerHTML = '';
    empty.hidden = receipts.length > 0;
    receipts.slice(0, 3).forEach(r => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'ph-row';
      const when = r.date ? this._prettyDate(r.date, false) : '';
      const cat = window.expenseLabels.displayCategory(r.category);
      row.innerHTML = `<span class="ph-row-text"><b>${this._escape(this._receiptLabel(r))}</b>` +
        `<small>${this._escape([when, cat].filter(Boolean).join(' · '))}</small></span>` +
        `<span class="ph-money">${this._money(parseFloat(r.amount) || 0)}</span>`;
      row.addEventListener('click', () => this.openEditReceipt(r));
      list.appendChild(row);
    });
  },
});
