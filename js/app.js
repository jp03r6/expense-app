/**
 * ExpenseSnap - Main UI Application Controller
 */

// Phone vs laptop: narrow or touch screens get the phone layouts (home screen,
// Sync scan-first). Must match the check in index.html's <head>.
const PHONE_QUERY = '(max-width: 768px), (pointer: coarse)';

const MOON_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
const SUN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';

class ExpenseApp {
  constructor() {
    this.currentReceipts = [];
    this.currentReport = null;
    this.allReceipts = [];
    // Date range used to build the PDF report. preset: this_month | last_month | last_90 | custom | month
    this.dateRange = { preset: 'this_month', month: null };
    this.selectedLayout = 'full';
    this.activeTab = 'tab-receipts';
    
    // Receipt form state
    this.stagedFile = null;
    this.stagedReceiptData = null;
    this.editingReceiptId = null;

    // PDF Preview state
    this.previewPdfDoc = null;
    this.previewCurrentPage = 1;
    this.previewTotalPages = 1;
    this.previewRequestId = 0;
    this.previewDebounceTimer = null;
    this.previewObjectUrl = null;
  }

  async init() {
    // 1. Initialize IndexedDB Store
    await window.store.init();
    await window.cloudSyncManager.init();
    // Accounts: never waits for the network (see js/cloud-account.js)
    if (window.accountManager) await window.accountManager.init();

    // 2. Register Service Worker for PWA
    if ('serviceWorker' in navigator) {
      // updateViaCache: 'none' makes the browser always check the server for a
      // newer sw.js instead of trusting its own HTTP cache.
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
        // Installed apps can stay open for days; look for an update whenever
        // the app comes back to the foreground.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      }).catch(err => {
        console.warn('Service worker registration failed:', err);
      });

      // When a new version takes over, reload once so the page and its code match.
      const hadController = !!navigator.serviceWorker.controller;
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return;
        reloading = true;
        window.location.reload();
      });
    }

    // 3. Bind UI Events
    this._bindEvents();
    this.initTheme();
    this.setupAccount();

    // 4. Subscribe to Store updates
    window.store.subscribe((event, data) => {
      this.handleStoreUpdate(event, data);
    });

    // 5. Initial Data Load
    await this.refreshAll();
    if (window.cloudSyncManager._linkProblem) this.showToast(window.cloudSyncManager._linkProblem, 'error');

    // 6. Setup Cloud Sync & QR Pairing
    window.cloudSyncManager.onStatusChange((status) => {
      this.handleSyncStatusChange(status);
    });
    this.setupSyncDeviceLayout();
    this.renderQrCode();
    this.setupPhoneHome();

    // A pairing link (?room=...) saves the room code, but never turns Sync on
    // by itself. Point the user at the switch instead.
    if (new URLSearchParams(window.location.search).has('room') && !window.cloudSyncManager.isEnabled()) {
      this.showFullApp('tab-settings');
      this.showToast('Room code saved. Turn on Sync to connect.', 'info');
    }
  }

  initTheme() {
    const savedTheme = localStorage.getItem('expensesnap_theme') || 
      (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    this.applyTheme(savedTheme);

    const toggleBtn = document.getElementById('btnThemeToggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') || 'light';
        const next = current === 'dark' ? 'light' : 'dark';
        this.applyTheme(next);
        localStorage.setItem('expensesnap_theme', next);
      });
    }
  }

  applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const phoneToggle = document.getElementById('mThemeToggle');
    if (phoneToggle) phoneToggle.checked = theme === 'dark';
    const icon = document.getElementById('themeIcon');
    if (icon) {
      // Static icon markup (no user text), so innerHTML is safe here
      icon.innerHTML = theme === 'dark' ? SUN_ICON : MOON_ICON;
      const btn = document.getElementById('btnThemeToggle');
      if (btn) btn.setAttribute('aria-label', theme === 'dark' ? 'Use light mode' : 'Use dark mode');
    }
  }

  _bindEvents() {
    // Modal closing is wired first, with one listener on the whole page, so
    // Cancel, the X, a tap outside the card, and the Escape key keep working
    // even if some later setup step fails.
    this._bindModalClosing();
    this._watchPreviewSize();

    // Navigation Tabs (Desktop & Mobile)
    document.querySelectorAll('[data-tab]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const tabId = btn.getAttribute('data-tab');
        // From the phone home screen, a tab opens the full app on that tab
        if (document.documentElement.classList.contains('show-home')) this.showFullApp(tabId);
        else this.switchTab(tabId);
      });
    });

    // Date range picker on the PDF tab
    this._bindDateRange();

    // Remember submitter name and department between visits
    ['pdfSubmitterName', 'pdfDepartment'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      const saved = localStorage.getItem('expensesnap_' + id);
      if (saved) el.value = saved;
      el.addEventListener('input', () => localStorage.setItem('expensesnap_' + id, el.value));
    });

    // Add Receipt Buttons
    const openAddModal = () => this.openAddModal();

    document.getElementById('btnAddReceiptHeader').addEventListener('click', openAddModal);
    document.getElementById('btnEmptyAdd').addEventListener('click', openAddModal);
    document.getElementById('fabAddReceipt').addEventListener('click', openAddModal);

    // Dropzone & File Input
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('fileInput');

    dropzone.addEventListener('click', () => fileInput.click());

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });

    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('drag-over');
    });

    dropzone.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        await this.handleFileUpload(e.dataTransfer.files[0]);
      }
    });

    fileInput.addEventListener('change', async (e) => {
      if (e.target.files && e.target.files.length > 0) {
        const file = e.target.files[0];
        // Clear the picker so choosing the same file again still triggers a change
        e.target.value = '';
        await this.handleFileUpload(file);
      }
    });

    // Rotate and enhance inside modal
    document.getElementById('btnModalRotate').addEventListener('click', async () => {
      if (!this.stagedReceiptData || !this.stagedReceiptData.dataUrl) return;
      const currentRot = (this.stagedReceiptData.rotation || 0) + 90;
      this.stagedReceiptData.rotation = currentRot % 360;
      
      const opt = await window.receiptManager.optimizeImage(
        this.stagedReceiptData.dataUrl,
        90,
        this.stagedReceiptData.enhanceContrast
      );
      this.stagedReceiptData.dataUrl = opt.dataUrl;
      this.stagedReceiptData.thumbnailDataUrl = opt.thumbnailUrl;
      document.getElementById('uploadPreviewImg').src = opt.dataUrl;
    });

    document.getElementById('btnModalEnhance').addEventListener('click', async () => {
      if (!this.stagedReceiptData || !this.stagedReceiptData.dataUrl) return;
      this.stagedReceiptData.enhanceContrast = !this.stagedReceiptData.enhanceContrast;
      
      const opt = await window.receiptManager.optimizeImage(
        this.stagedReceiptData.dataUrl,
        0,
        this.stagedReceiptData.enhanceContrast
      );
      this.stagedReceiptData.dataUrl = opt.dataUrl;
      this.stagedReceiptData.thumbnailDataUrl = opt.thumbnailUrl;
      document.getElementById('uploadPreviewImg').src = opt.dataUrl;
      this.showToast(this.stagedReceiptData.enhanceContrast ? 'Contrast boost on' : 'Contrast boost off', 'info');
    });

    // Save Receipt to Store
    document.getElementById('btnSaveReceipt').addEventListener('click', async () => {
      const date = document.getElementById('inputDate').value;
      const amount = parseFloat(document.getElementById('inputAmount').value) || 0;
      const category = document.getElementById('inputCategory').value;
      const paymentMethod = document.getElementById('inputPayment').value;
      const notes = document.getElementById('inputNotes').value.trim();

      if (!this.stagedReceiptData && !this.editingReceiptId) {
        this.showToast('Add a photo or PDF of the receipt first.', 'error');
        return;
      }

      if (this.editingReceiptId) {
        // Update existing receipt
        const updated = await window.store.updateReceipt(this.editingReceiptId, {
          date,
          amount,
          category,
          paymentMethod,
          notes
        });
        if (updated) window.cloudSyncManager.broadcastReceiptUpdated(updated);
        this.showToast('Receipt updated', 'success');
      } else {
        // Add new receipt
        const staged = this.stagedReceiptData;
        const added = await window.store.addReceipt({
          ...staged,
          date,
          amount,
          merchant: '',
          category,
          paymentMethod,
          notes,
          // Receipts are one list now; the stored reportId just keeps older
          // versions and sync working.
          reportId: window.store.activeReportId
        });
        if (added) window.cloudSyncManager.broadcastReceiptAdded(added);
        this.showToast('Receipt saved', 'success');
      }

      this.closeModal('modalAddReceipt');
    });

    // Quick Sample Demo Receipts Button
    document.getElementById('btnQuickSample').addEventListener('click', async () => {
      await this.loadSampleReceipts();
    });

    // Spreadsheet Companion: 1-Click Copy for Excel
    document.getElementById('btnCopyExcel').addEventListener('click', async () => {
      try {
        const res = await window.spreadsheetHelper.copyTableForExcel(this._receiptsInRange(this._computeRange()), true);
        this.showToast(`Copied ${res.count} rows. Paste into your company sheet with Ctrl+V.`, 'success');
      } catch (err) {
        this.showToast('Failed to copy: ' + err.message, 'error');
      }
    });

    // Spreadsheet Companion: Export .xlsx
    document.getElementById('btnExportXlsx').addEventListener('click', async () => {
      try {
        const range = this._computeRange();
        await window.spreadsheetHelper.exportToExcel(this._exportMeta(range), this._receiptsInRange(range));
        this.showToast('Excel workbook downloaded', 'success');
      } catch (err) {
        this.showToast('Export failed: ' + err.message, 'error');
      }
    });

    // Spreadsheet Companion: Export CSV
    document.getElementById('btnExportCsv').addEventListener('click', () => {
      try {
        const range = this._computeRange();
        window.spreadsheetHelper.exportToCsv(this._exportMeta(range), this._receiptsInRange(range));
        this.showToast('CSV downloaded', 'success');
      } catch (err) {
        this.showToast('Export failed: ' + err.message, 'error');
      }
    });

    // PDF Layout Options Picker (native radios)
    document.querySelectorAll('input[name="pdfLayout"]').forEach(input => {
      input.addEventListener('change', () => {
        if (!input.checked) return;
        this.selectedLayout = input.value;
        this.schedulePdfPreviewRefresh(true);
      });
    });

    // Auto-refresh preview when compile options change
    const chkAddCover = document.getElementById('chkAddCover');
    if (chkAddCover) {
      chkAddCover.addEventListener('change', () => this.schedulePdfPreviewRefresh(true));
    }
    ['pdfSubmitterName', 'pdfDepartment'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', () => this.schedulePdfPreviewRefresh(false));
      }
    });

    // PDF Compilation & Download
    document.getElementById('btnCompilePdf').addEventListener('click', async () => {
      await this.compileAndDownloadPdf();
    });

    // PDF Preview Pagination
    document.getElementById('btnPrevPage').addEventListener('click', () => {
      if (this.previewCurrentPage > 1) {
        this.previewCurrentPage--;
        this.renderPreviewPage(this.previewCurrentPage);
      }
    });

    document.getElementById('btnNextPage').addEventListener('click', () => {
      if (this.previewCurrentPage < this.previewTotalPages) {
        this.previewCurrentPage++;
        this.renderPreviewPage(this.previewCurrentPage);
      }
    });

    // Sync Badge in Header
    const syncBadge = document.getElementById('syncBadge');
    if (syncBadge) {
      syncBadge.addEventListener('click', () => {
        this.switchTab('tab-settings');
        this.renderQrCode();
      });
    }

    // In-App QR Scanner Trigger & Close
    ['btnOpenQrScanner', 'btnScanLaptopQr'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', () => this.startQrScanner());
    });
    const btnCloseQr = document.getElementById('btnCloseQrScanner');
    if (btnCloseQr) {
      btnCloseQr.addEventListener('click', () => this.stopQrScanner());
    }
    const btnCancelScan = document.getElementById('btnCancelScan');
    if (btnCancelScan) {
      btnCancelScan.addEventListener('click', () => this.stopQrScanner());
    }

    // Multi-Device Cloud Sync Controls
    const toggleSync = document.getElementById('toggleSync');
    if (toggleSync) {
      toggleSync.addEventListener('change', async () => {
        const on = toggleSync.checked;
        await window.cloudSyncManager.setEnabled(on);
        if (on) {
          this.renderQrCode();
          this.showToast('Sync is on. Messages are encrypted end to end.', 'info');
        } else {
          this.showToast('Sync is off. Receipts stay on this device.', 'info');
        }
      });
    }

    document.getElementById('btnCopyPairLink').addEventListener('click', () => {
      const link = window.cloudSyncManager.getPairingLink();
      navigator.clipboard.writeText(link);
      this.showToast('Sync link copied. Open it on your other device.', 'success');
    });

    const btnNewRoom = document.getElementById('btnNewRoomCode');
    if (btnNewRoom) {
      btnNewRoom.addEventListener('click', () => {
        const newCode = window.cloudSyncManager.generateRoomCode();
        window.cloudSyncManager.setRoomCode(newCode);
        this.renderQrCode();
        this.showToast('New room code made. Pair your other devices again.', 'info');
      });
    }

    document.getElementById('btnJoinRoom').addEventListener('click', () => {
      const code = document.getElementById('inputJoinRoom').value.trim();
      if (code) {
        try {
          window.cloudSyncManager.setRoomCode(code);
        } catch (err) {
          this.showToast(err.message, 'error');
          return;
        }
        this.renderQrCode();
        this.showToast('Paired. This device joined the sync room.', 'success');
      }
    });

    // Backup & Restore
    document.getElementById('btnExportBackup').addEventListener('click', () => this.exportBackup());
    document.getElementById('mBakShare').addEventListener('click', () => this._shareBackup());
    document.getElementById('mBakDownload').addEventListener('click', () => {
      const file = this._pendingBackup;
      this.closeModal('modalBackup');
      if (file) this._downloadBackup(file);
    });

    document.getElementById('inputRestoreBackup').addEventListener('change', async (e) => {
      if (e.target.files && e.target.files.length > 0) {
        const file = e.target.files[0];
        const text = await file.text();
        try {
          await window.store.importFullBackup(text);
          this.showToast('Backup restored', 'success');
          await this.refreshAll();
        } catch (err) {
          this.showToast('Failed to restore backup: ' + err.message, 'error');
        }
      }
    });

  }

  // --- Export backup: let the user choose where the file goes ---
  _backupFileName() {
    return `ExpenseSnap-backup-${this._localISO(new Date())}.json`;
  }

  async exportBackup() {
    const name = this._backupFileName();
    // 1) Save As dialog (Chrome/Edge on laptops, Chrome 132+ on Android).
    //    Ask for the file first, while the click still counts as a user gesture.
    if (typeof window.showSaveFilePicker === 'function') {
      let handle;
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: name,
          id: 'expensesnap-backup',
          types: [{ description: 'ExpenseSnap backup', accept: { 'application/json': ['.json'] } }],
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return; // cancelled: say nothing
        handle = null; // picker blocked: fall through to the other ways
      }
      if (handle) {
        try {
          const json = await window.store.exportFullBackup();
          const writable = await handle.createWritable();
          await writable.write(new Blob([json], { type: 'application/json' }));
          await writable.close();
          this._backupDone(`Backup saved as ${handle.name || name}`);
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          this.showToast('Could not save the backup: ' + (err && err.message || err), 'error');
        }
        return;
      }
    }
    const json = await window.store.exportFullBackup();
    const file = new File([json], name, { type: 'application/json' });
    // 2) Share sheet with a file (iPhone, older Android): offer "Save to a folder…" or "Download".
    let canShareFile = false;
    try { canShareFile = !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { canShareFile = false; }
    if (canShareFile) {
      this._pendingBackup = file;
      document.getElementById('mBakName').textContent = name;
      this.openModal('modalBackup');
      return;
    }
    // 3) Plain download.
    this._downloadBackup(file);
  }

  async _shareBackup() {
    const file = this._pendingBackup;
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: file.name });
      this.closeModal('modalBackup');
      this._backupDone('Backup sent to the app you picked');
    } catch (err) {
      if (err && err.name === 'AbortError') return; // closed the share sheet: stay here
      this.showToast('Could not share the backup. Try Download instead.', 'error');
    }
  }

  _downloadBackup(file) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this._backupDone('Backup file downloaded');
  }

  _backupDone(message) {
    try { localStorage.setItem('expensesnap_lastBackupAt', new Date().toISOString()); } catch (e) { /* private mode */ }
    this.showToast(message, 'success');
  }

  switchTab(tabId) {
    if (document.documentElement.classList.contains('is-phone') && this.activeTab !== tabId) {
      window.scrollTo(0, 0);
    }
    this.activeTab = tabId;
    
    // Update Desktop Tabs
    document.querySelectorAll('.nav-tabs .tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
    });

    // Update Mobile Nav
    document.querySelectorAll('.mobile-nav-bar .mobile-nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
    });

    // Update View Containers
    document.querySelectorAll('.tab-view').forEach(view => {
      view.classList.toggle('active', view.id === tabId);
    });

    // The PDF and Ledger tabs share ONE "Which receipts?" card: move it into
    // the tab being opened so both always show the same date range.
    const slot = document.querySelector(`[data-range-slot="${tabId}"]`);
    const rangeCard = document.getElementById('dateRangeCard');
    if (slot && rangeCard && rangeCard.parentElement !== slot) slot.appendChild(rangeCard);

    // If PDF tab selected, trigger preview refresh
    if (tabId === 'tab-pdf') {
      this.schedulePdfPreviewRefresh(true);
    }

    // If Settings tab selected, re-render QR code
    if (tabId === 'tab-settings') {
      this.renderQrCode();
      this.renderPhoneSettings();
    }
  }

  _bindModalClosing() {
    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('.modal-close');
      if (closeBtn) {
        const modal = closeBtn.closest('.modal-overlay');
        if (modal) this._dismissModal(modal);
        return;
      }
      // Tap on the dark backdrop (not on the card itself)
      if (e.target.classList && e.target.classList.contains('modal-overlay')) {
        this._dismissModal(e.target);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const open = document.querySelectorAll('.modal-overlay.open');
      if (open.length) this._dismissModal(open[open.length - 1]);
    });
  }

  _dismissModal(modal) {
    if (modal.id === 'modalQrScanner') {
      this.stopQrScanner(); // also turns the camera off
      return;
    }
    modal.classList.remove('open');
    if (modal.id === 'modalRange') this._onRangeSheetClosed();
    if (modal.id === 'modalAddReceipt') {
      this.editingReceiptId = null;
      this.stagedReceiptData = null;
    }
  }

  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('open');
  }

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('open');
  }

  // Opens the add-receipt form, empty and ready for a photo or PDF.
  openAddModal() {
    this.editingReceiptId = null;
    this.stagedReceiptData = null;
    document.getElementById('modalReceiptTitle').textContent = 'Add a receipt';
    document.getElementById('uploadPreviewSection').style.display = 'none';
    document.getElementById('dropzone').style.display = 'block';
    document.getElementById('inputDate').value = this._localISO(new Date());
    document.getElementById('inputAmount').value = '';
    document.getElementById('inputNotes').value = '';
    this._fillLabeledSelect('inputCategory', window.expenseLabels.CATEGORIES, 'Meals', window.expenseLabels.canonicalCategory);
    this._fillLabeledSelect('inputPayment', window.expenseLabels.PAYMENTS, 'Corporate Card', window.expenseLabels.canonicalPayment);
    this.openModal('modalAddReceipt');
  }

  // Opens a saved receipt in the edit form.
  openEditReceipt(r, title = 'Edit receipt') {
    this.editingReceiptId = r.id;
    this.stagedReceiptData = null;
    document.getElementById('modalReceiptTitle').textContent = title;
    document.getElementById('inputDate').value = r.date || '';
    document.getElementById('inputAmount').value = r.amount || '';
    this._fillLabeledSelect('inputCategory', window.expenseLabels.CATEGORIES, r.category, window.expenseLabels.canonicalCategory);
    this._fillLabeledSelect('inputPayment', window.expenseLabels.PAYMENTS, r.paymentMethod, window.expenseLabels.canonicalPayment);
    document.getElementById('inputNotes').value = r.notes || '';

    document.getElementById('uploadPreviewImg').src = r.dataUrl || r.thumbnailDataUrl;
    document.getElementById('uploadPreviewSection').style.display = 'flex';
    document.getElementById('dropzone').style.display = 'none';

    this.openModal('modalAddReceipt');
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3800);
  }

  // ---- Date range for reports -------------------------------------------
  // All dates are plain local calendar dates in YYYY-MM-DD form (the same
  // form receipts are saved in), so comparisons never shift by a day the way
  // UTC timestamps can.

  _localISO(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  _prettyDate(iso, withYear = true) {
    const [y, m, d] = iso.split('-').map(Number);
    const opts = withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' };
    return new Date(y, m - 1, d).toLocaleDateString('en-US', opts);
  }

  _monthName(ym, style = 'long') {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: style, year: 'numeric' });
  }

  _rangeLabel(from, to) {
    if (!from && !to) return 'any date';
    if (!from) return `on or before ${this._prettyDate(to)}`;
    if (!to) return `on or after ${this._prettyDate(from)}`;
    if (from === to) return this._prettyDate(from);
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    return `${this._prettyDate(from, !sameYear)} – ${this._prettyDate(to)}`;
  }

  _computeRange() {
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth();
    const iso = d => this._localISO(d);
    const { preset, month } = this.dateRange;
    let from = null, to = null, label;

    if (preset === 'last_month') {
      from = iso(new Date(y, m - 1, 1));
      to = iso(new Date(y, m, 0));
      label = this._monthName(from.slice(0, 7));
    } else if (preset === 'last_90') {
      from = iso(new Date(y, m, today.getDate() - 89)); // 90 days including today
      to = iso(today);
    } else if (preset === 'month' && month) {
      const [my, mm] = month.split('-').map(Number);
      from = `${month}-01`;
      to = iso(new Date(my, mm, 0)); // day 0 of next month = last day of this month
      label = this._monthName(month);
    } else if (preset === 'custom') {
      from = document.getElementById('rangeFrom').value || null;
      to = document.getElementById('rangeTo').value || null;
      if (from && to && from > to) [from, to] = [to, from];
    } else {
      from = iso(new Date(y, m, 1));
      to = iso(new Date(y, m + 1, 0));
      label = this._monthName(from.slice(0, 7));
    }
    return { from, to, label: label || this._rangeLabel(from, to) };
  }

  _chronological(list) {
    return [...list].sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || '')) || (a.createdAt || 0) - (b.createdAt || 0));
  }

  // Receipts whose date falls inside the range (both ends included), oldest first
  _receiptsInRange(range) {
    return this._chronological(this.allReceipts.filter(r => {
      if (!r.date) return false;
      if (range.from && r.date < range.from) return false;
      if (range.to && r.date > range.to) return false;
      return true;
    }));
  }

  _reportMetaForRange(range, submitterName, department) {
    return {
      ...(this.currentReport || {}),
      title: `Expense Report – ${range.label}`,
      periodLabel: range.from && range.to ? this._rangeLabel(range.from, range.to) : range.label,
      submitterName,
      department
    };
  }

  _exportMeta(range) {
    const from = range.from || 'start';
    const to = range.to || this._localISO(new Date());
    return {
      title: `Expense Ledger – ${range.label}`,
      periodLabel: range.from && range.to ? this._rangeLabel(range.from, range.to) : range.label,
      fileBase: `Expense_Ledger_${from}_to_${to}`,
      submitterName: (document.getElementById('pdfSubmitterName').value || '').trim(),
      department: (document.getElementById('pdfDepartment').value || '').trim()
    };
  }

  _categorySlug(category) {
    return window.expenseLabels.categorySlug(category);
  }

  _fillLabeledSelect(selectId, options, current, canonicalize) {
    const selectEl = document.getElementById(selectId);
    if (!selectEl) return;
    const canon = canonicalize(current);
    const raw = (current || '').trim();
    selectEl.innerHTML = '';

    const addOption = (value, selected) => {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = value;
      if (selected) opt.selected = true;
      selectEl.appendChild(opt);
    };

    if (raw && !canon && !options.includes(raw)) {
      addOption(raw, true);
    }
    options.forEach(opt => addOption(opt, canon ? canon === opt : raw === opt));
  }

  _optionsHtml(options, current, canonicalize) {
    const canon = canonicalize(current);
    const raw = (current || '').trim();
    const parts = [];
    if (raw && !canon && !options.includes(raw)) {
      parts.push(`<option value="${this._escape(raw)}" selected>${this._escape(raw)}</option>`);
    }
    options.forEach(opt => {
      const selected = (canon ? canon === opt : raw === opt) ? ' selected' : '';
      parts.push(`<option value="${this._escape(opt)}"${selected}>${this._escape(opt)}</option>`);
    });
    return parts.join('');
  }

  // Makes any value safe to put inside HTML text or a quoted attribute.
  _escape(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Only our own photo data (data:image/... or blob:) may be used as a
  // picture address. Anything else (for example a crafted value from a
  // backup file or the sync relay) shows no picture instead.
  _safeImg(src) {
    const s = typeof src === 'string' ? src : '';
    return /^(data:image\/[a-z0-9.+-]+;base64,|blob:)/i.test(s) ? this._escape(s) : '';
  }
}

// The header's default label is "Local Mode". Signed-out people never see
// the header (the sign-in page covers it). If this device already has an
// account, correct the label now — before init() waits on the database —
// so "Local Mode" never flashes after a refresh.
try {
  if (localStorage.getItem('expensesnap_account_uid')) {
    const syncText = document.getElementById('syncText');
    if (syncText) syncText.textContent = 'Account';
  }
} catch (e) {}

// Bootstrap Application on DOM Ready
window.addEventListener('DOMContentLoaded', () => {
  window.expenseApp = new ExpenseApp();
  window.expenseApp.init();
});
