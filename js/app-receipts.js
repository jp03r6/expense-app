/**
 * ExpenseSnap - Receipts screen: adding files, the receipts grid, phone receipts list and detail, sample receipts.
 *
 * These are methods of the ExpenseApp class from js/app.js, moved here to keep
 * each file about one screen. They are added to the class with
 * Object.assign(ExpenseApp.prototype, ...), so they work exactly as if they
 * were written inside the class. This file must load after js/app.js.
 */

Object.assign(ExpenseApp.prototype, {
  // Title shown for a receipt: Notes, or "Receipt" when notes are empty.
  // Older records may still have a merchant field in storage; it is not shown.
  _receiptLabel(r) {
    const notes = String(r && r.notes || '').trim();
    return notes || 'Receipt';
  },

  _money(n) {
    return '$' + (parseFloat(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  async handleFileUpload(file) {
    try {
      const processed = await window.receiptManager.processFile(file);
      this.stagedReceiptData = processed;

      // Populate modal form fields with inferred smart defaults
      document.getElementById('inputDate').value = processed.date || this._localISO(new Date());
      document.getElementById('inputCategory').value = processed.category;
      document.getElementById('inputNotes').value = processed.notes;

      // Show preview
      const previewImg = document.getElementById('uploadPreviewImg');
      previewImg.src = processed.dataUrl || processed.thumbnailDataUrl;
      document.getElementById('uploadPreviewSection').style.display = 'flex';
      document.getElementById('dropzone').style.display = 'none';

    } catch (err) {
      console.error(err);
      this.showToast('Could not open that file: ' + err.message, 'error');
    }
  },

  async handleStoreUpdate(event, data) {
    await this.refreshAll();
  },

  async refreshAll() {
    // Receipts are one list, newest first. Report folders still exist in the
    // database (nothing is deleted) but are no longer used to group receipts.
    this.currentReport = await window.store.getActiveReport();
    this.allReceipts = await window.store.getAllReceipts();
    const nameEl = document.getElementById('pdfSubmitterName');
    if (nameEl && !nameEl.value && this.currentReport && this.currentReport.submitterName) {
      nameEl.value = this.currentReport.submitterName;
    }
    this.currentReceipts = [...this.allReceipts].sort((a, b) =>
      String(b.date || '').localeCompare(String(a.date || '')) || (b.createdAt || 0) - (a.createdAt || 0));

    // 3. Calculate Totals
    let total = 0;
    this.currentReceipts.forEach(r => {
      total += parseFloat(r.amount) || 0;
    });

    const totalFormatted = `$${total.toFixed(2)}`;
    const headerTotal = document.getElementById('headerTotal');
    if (headerTotal) headerTotal.textContent = totalFormatted;
    document.getElementById('badgeReceiptCount').textContent = this.currentReceipts.length;
    const heroTotal = document.getElementById('heroTotal');
    const heroCount = document.getElementById('heroCount');
    const heroLabel = document.getElementById('heroCountLabel');
    if (heroTotal) heroTotal.textContent = totalFormatted;
    if (heroCount) heroCount.textContent = this.currentReceipts.length;
    if (heroLabel) heroLabel.textContent = this.currentReceipts.length === 1 ? 'receipt' : 'receipts';

    // 4. Render Receipts Grid
    this.renderReceiptsGrid();
    this.renderPhoneReceipts();

    // 5. Render Spreadsheet Ledger Table
    this.renderLedgerTable();

    // 6. Date range picker (month shortcuts, count and total) + preview
    this.renderDateRange();
    if (this.activeTab === 'tab-pdf') this.schedulePdfPreviewRefresh(false);

    // 7. Phone home screen (month total and recent receipts)
    this.renderPhoneHome();
  },

  renderReceiptsGrid() {
    const grid = document.getElementById('receiptsGrid');
    const emptyState = document.getElementById('emptyReceipts');

    if (this.currentReceipts.length === 0) {
      grid.style.display = 'none';
      emptyState.style.display = 'block';
      return;
    }

    grid.style.display = 'grid';
    emptyState.style.display = 'none';
    grid.innerHTML = '';

    this.currentReceipts.forEach((r, idx) => {
      const card = document.createElement('div');
      const catSlug = this._categorySlug(r.category);
      card.className = `receipt-card cat-${catSlug}`;

      const typeBadge = r.type === 'pdf' ? '<span class="receipt-type-badge type-pdf">PDF</span>' : '';

      card.innerHTML = `
        <div class="receipt-card-header">
          <span class="category-badge cat-${catSlug}">${this._escape(window.expenseLabels.displayCategory(r.category))}</span>
        </div>
        <div class="receipt-thumb-wrapper" title="Click to inspect receipt">
          ${typeBadge}
          <img class="receipt-thumb" src="${this._safeImg(r.thumbnailDataUrl || r.dataUrl)}" alt="${this._escape(this._receiptLabel(r))}">
        </div>
        <div class="receipt-card-body">
          <div class="receipt-merchant">${this._escape(this._receiptLabel(r))}</div>
          <div class="receipt-meta">
            <span>${this._escape(r.date || 'No date')}</span>
            <span class="receipt-amount">$${(parseFloat(r.amount) || 0).toFixed(2)}</span>
          </div>
        </div>
        <div class="receipt-card-footer">
          <div class="card-actions">
            <button class="btn btn-secondary btn-sm btn-icon btn-quick-rotate" type="button" aria-label="Rotate receipt"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M240,56v48a8,8,0,0,1-8,8H184a8,8,0,0,1,0-16H211.4L184.81,71.64l-.25-.24a80,80,0,1,0-1.67,114.78,8,8,0,0,1,11,11.63A95.44,95.44,0,0,1,128,224h-1.32A96,96,0,1,1,195.75,60L224,85.8V56a8,8,0,1,1,16,0Z"/></svg></button>
          </div>
          <div class="card-actions">
            <button class="btn btn-secondary btn-sm btn-edit" type="button">Edit</button>
            <button class="btn btn-ghost-danger btn-sm btn-delete" type="button">Delete</button>
          </div>
        </div>
      `;

      // Zoom viewer
      card.querySelector('.receipt-thumb-wrapper').addEventListener('click', () => {
        document.getElementById('zoomTitle').textContent = `${this._receiptLabel(r)} - $${(parseFloat(r.amount) || 0).toFixed(2)}`;
        document.getElementById('zoomImg').src = r.dataUrl || r.thumbnailDataUrl;
        this.openModal('modalZoom');
      });

      // Quick Rotate
      card.querySelector('.btn-quick-rotate').addEventListener('click', async (e) => {
        e.stopPropagation();
        await this.rotateReceipt(r);
      });

      // Edit Details
      card.querySelector('.btn-edit').addEventListener('click', (e) => {
        e.stopPropagation();
        this.openEditReceipt(r, 'Edit receipt');
      });

      // Delete
      card.querySelector('.btn-delete').addEventListener('click', async (e) => {
        e.stopPropagation();
        await this.deleteReceiptWithConfirm(r);
      });

      grid.appendChild(card);
    });
  },

  // Rotate a receipt photo 90° (used by the laptop grid and the phone detail sheet)
  async rotateReceipt(r) {
    const currentRot = (r.rotation || 0) + 90;
    const opt = await window.receiptManager.optimizeImage(r.dataUrl, 90, r.enhanceContrast);
    const updated = await window.store.updateReceipt(r.id, {
      rotation: currentRot % 360,
      dataUrl: opt.dataUrl,
      thumbnailDataUrl: opt.thumbnailUrl
    });
    this.showToast('Receipt rotated 90°', 'info');
    return updated;
  },

  async deleteReceiptWithConfirm(r) {
    if (!confirm(`Delete this receipt?`)) return false;
    await window.store.deleteReceipt(r.id);
    this.showToast('Receipt removed', 'info');
    return true;
  },

  _openZoom(r) {
    document.getElementById('zoomTitle').textContent = `${this._receiptLabel(r)} - $${(parseFloat(r.amount) || 0).toFixed(2)}`;
    document.getElementById('zoomImg').src = r.dataUrl || r.thumbnailDataUrl;
    this.openModal('modalZoom');
  },

  _shortDate(iso) {
    return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? this._prettyDate(iso, false) : 'No date';
  },

  // ---- Phone Receipts: search, category chips, list grouped by month ----
  setupPhoneReceipts() {
    this.phoneRecFilter = { q: '', cat: '' };
    const search = document.getElementById('mRecSearch');
    search.addEventListener('input', () => {
      this.phoneRecFilter.q = search.value;
      this.renderPhoneReceipts();
    });
    document.getElementById('mRecChips').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-cat]');
      if (!chip) return;
      this.phoneRecFilter.cat = chip.dataset.cat;
      this.renderPhoneReceipts();
    });
    document.getElementById('mRecClear').addEventListener('click', () => {
      search.value = '';
      this.phoneRecFilter = { q: '', cat: '' };
      this.renderPhoneReceipts();
    });
    document.getElementById('mRecAdd').addEventListener('click', () => this.openAddModal());
    document.getElementById('mRecEmptyAdd').addEventListener('click', () => this.openAddModal());
    document.getElementById('mRecList').addEventListener('click', (e) => {
      const row = e.target.closest('[data-id]');
      if (!row) return;
      const r = this.allReceipts.find(x => String(x.id) === row.dataset.id);
      if (r) this.openReceiptDetail(r);
    });

    // Detail sheet actions
    document.getElementById('mDetPhoto').addEventListener('click', () => {
      const r = this._detailReceipt();
      if (r) this._openZoom(r);
    });
    document.getElementById('mDetEdit').addEventListener('click', () => {
      const r = this._detailReceipt();
      if (!r) return;
      this.closeModal('modalReceiptDetail');
      this.openEditReceipt(r, 'Edit receipt');
    });
    document.getElementById('mDetRotate').addEventListener('click', async (e) => {
      const r = this._detailReceipt();
      if (!r) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const updated = await this.rotateReceipt(r);
        if (updated) this._fillReceiptDetail(updated);
      } finally {
        btn.disabled = false;
      }
    });
    document.getElementById('mDetDelete').addEventListener('click', async () => {
      const r = this._detailReceipt();
      if (r && await this.deleteReceiptWithConfirm(r)) this.closeModal('modalReceiptDetail');
    });
  },

  _detailReceipt() {
    return this.allReceipts.find(x => x.id === this.detailReceiptId) || null;
  },

  openReceiptDetail(r) {
    this.detailReceiptId = r.id;
    this._fillReceiptDetail(r);
    this.openModal('modalReceiptDetail');
  },

  _fillReceiptDetail(r) {
    const labels = window.expenseLabels;
    document.getElementById('mDetImg').src = r.thumbnailDataUrl || r.dataUrl || '';
    document.getElementById('mDetImg').alt = this._receiptLabel(r);
    document.getElementById('mDetMerchant').textContent = this._receiptLabel(r);
    document.getElementById('mDetAmount').textContent = this._money(r.amount);
    let when = 'No date';
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) {
      const [y, m, d] = r.date.split('-').map(Number);
      when = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    }
    const bits = [labels.displayCategory(r.category)];
    if (r.paymentMethod) bits.push(labels.displayPayment ? labels.displayPayment(r.paymentMethod) : r.paymentMethod);
    if (r.type === 'pdf') bits.push('PDF');
    document.getElementById('mDetMeta').innerHTML = `${this._escape(when)}<br>${this._escape(bits.join(' · '))}`;
    document.getElementById('mDetNotes').textContent = '';
  },

  renderPhoneReceipts() {
    const list = document.getElementById('mRecList');
    if (!list) return;
    const labels = window.expenseLabels;
    const all = this.currentReceipts || [];
    const total = all.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
    document.getElementById('mRecSub').innerHTML = all.length
      ? `${all.length} ${all.length === 1 ? 'receipt' : 'receipts'} · <span class="mt-money">${this._money(total)}</span>`
      : 'Nothing saved yet';

    const { q, cat } = this.phoneRecFilter || { q: '', cat: '' };
    document.querySelectorAll('#mRecChips [data-cat]').forEach(chip =>
      chip.setAttribute('aria-pressed', String(chip.dataset.cat === cat)));

    const needle = q.trim().toLowerCase();
    const shown = all.filter(r => {
      if (cat && labels.displayCategory(r.category) !== cat) return false;
      if (!needle) return true;
      return [this._receiptLabel(r), r.notes, labels.displayCategory(r.category), (parseFloat(r.amount) || 0).toFixed(2)]
        .some(v => String(v || '').toLowerCase().includes(needle));
    });

    document.getElementById('mRecTools').hidden = all.length === 0;
    document.getElementById('mRecEmpty').hidden = all.length !== 0;
    document.getElementById('mRecNoMatch').hidden = !(all.length && !shown.length);

    // Group by month, newest first (the list is already newest first)
    const groups = [];
    shown.forEach(r => {
      const key = /^\d{4}-\d{2}/.test(r.date || '') ? r.date.slice(0, 7) : '';
      let g = groups.find(x => x.key === key);
      if (!g) groups.push(g = { key, items: [] });
      g.items.push(r);
    });
    list.innerHTML = groups.map(g => {
      const sum = g.items.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
      const rows = g.items.map(r => {
        const label = this._receiptLabel(r);
        const meta = [this._shortDate(r.date), labels.displayCategory(r.category)];
        if (r.type === 'pdf') meta.push('PDF');
        return `<button type="button" class="mt-row" data-id="${this._escape(String(r.id))}" aria-label="${this._escape(`${label}, ${this._money(r.amount)}, ${this._shortDate(r.date)}`)}">` +
          `<img class="mt-thumb" src="${this._safeImg(r.thumbnailDataUrl || r.dataUrl)}" alt="" loading="lazy">` +
          `<span class="mt-row-t"><b>${this._escape(label)}</b><small>${this._escape(meta.join(' · '))}</small></span>` +
          `<span class="mt-money">${this._money(r.amount)}</span></button>`;
      }).join('');
      return `<div class="mt-group-h"><span>${this._escape(g.key ? this._monthName(g.key) : 'No date')}</span><span>${g.items.length} · ${this._money(sum)}</span></div><div class="mt-list">${rows}</div>`;
    }).join('');

    // Keep an open detail sheet in step with edits made elsewhere (e.g. from the account)
    if (this.detailReceiptId && document.getElementById('modalReceiptDetail').classList.contains('open')) {
      const r = this._detailReceipt();
      if (r) this._fillReceiptDetail(r);
      else this.closeModal('modalReceiptDetail');
    }
  },

  async loadSampleReceipts() {
    this.showToast('Generating demo receipts...', 'info');

    // Sample 1: Uber Rideshare Receipt (Digital style)
    const uberCanvas = document.createElement('canvas');
    uberCanvas.width = 600;
    uberCanvas.height = 800;
    const uCtx = uberCanvas.getContext('2d');
    uCtx.fillStyle = '#000000';
    uCtx.fillRect(0, 0, 600, 100);
    uCtx.fillStyle = '#ffffff';
    uCtx.font = 'bold 36px sans-serif';
    uCtx.fillText('Uber', 40, 65);
    uCtx.fillStyle = '#ffffff';
    uCtx.fillRect(0, 100, 600, 700);
    uCtx.fillStyle = '#1e293b';
    uCtx.font = 'bold 26px sans-serif';
    uCtx.fillText('Trip Receipt: Airport to Hotel', 40, 160);
    uCtx.font = '18px sans-serif';
    uCtx.fillStyle = '#64748b';
    uCtx.fillText('Date: 2026-11-10 18:42 EST', 40, 200);
    uCtx.fillText('Driver: Michael S. (Toyota Camry)', 40, 230);
    uCtx.strokeStyle = '#e2e8f0';
    uCtx.lineWidth = 2;
    uCtx.strokeRect(40, 270, 520, 260);
    uCtx.fillStyle = '#0f172a';
    uCtx.font = '20px sans-serif';
    uCtx.fillText('Trip Fare', 60, 320);
    uCtx.fillText('$28.50', 460, 320);
    uCtx.fillText('Tolls & Surcharges', 60, 370);
    uCtx.fillText('$4.25', 460, 370);
    uCtx.fillText('Tip', 60, 420);
    uCtx.fillText('$5.00', 460, 420);
    uCtx.font = 'bold 24px sans-serif';
    uCtx.fillText('Total Charged', 60, 490);
    uCtx.fillStyle = '#047857';
    uCtx.fillText('$37.75', 450, 490);
    const uberUrl = uberCanvas.toDataURL('image/jpeg', 0.9);

    // Sample 2: Restaurant Dinner Receipt (Paper thermal style)
    const restCanvas = document.createElement('canvas');
    restCanvas.width = 500;
    restCanvas.height = 700;
    const rCtx = restCanvas.getContext('2d');
    rCtx.fillStyle = '#faf8f5'; // Off-white receipt paper
    rCtx.fillRect(0, 0, 500, 700);
    rCtx.fillStyle = '#262626';
    rCtx.font = 'bold 26px monospace';
    rCtx.textAlign = 'center';
    rCtx.fillText('THE CAPITAL GRILLE', 250, 60);
    rCtx.font = '16px monospace';
    rCtx.fillText('1338 Chestnut St, Philadelphia PA', 250, 90);
    rCtx.fillText('Server: Sarah H. | Table: 14', 250, 120);
    rCtx.fillText('--------------------------------', 250, 150);
    rCtx.textAlign = 'left';
    rCtx.fillText('2  Bone-in Ribeye         124.00', 50, 190);
    rCtx.fillText('1  Lobster Mac & Cheese    22.00', 50, 220);
    rCtx.fillText('2  Sparkling Water         14.00', 50, 250);
    rCtx.fillText('1  Espresso                 6.00', 50, 280);
    rCtx.textAlign = 'center';
    rCtx.fillText('--------------------------------', 250, 320);
    rCtx.textAlign = 'left';
    rCtx.fillText('SUBTOTAL:                 166.00', 50, 360);
    rCtx.fillText('TAX (8%):                  13.28', 50, 390);
    rCtx.fillText('TIP (20%):                 33.20', 50, 420);
    rCtx.font = 'bold 20px monospace';
    rCtx.fillText('TOTAL:                   $212.48', 50, 470);
    rCtx.font = '14px monospace';
    rCtx.fillText('AUTH CODE: 849204 | VISA ****4921', 50, 520);
    rCtx.textAlign = 'center';
    rCtx.fillText('Thank You for Dining With Us!', 250, 580);
    const restUrl = restCanvas.toDataURL('image/jpeg', 0.9);

    // Sample 3: Starbucks Coffee & Breakfast
    const starCanvas = document.createElement('canvas');
    starCanvas.width = 440;
    starCanvas.height = 560;
    const sCtx = starCanvas.getContext('2d');
    sCtx.fillStyle = '#ffffff';
    sCtx.fillRect(0, 0, 440, 560);
    sCtx.fillStyle = '#006241'; // Starbucks green
    sCtx.fillRect(0, 0, 440, 70);
    sCtx.fillStyle = '#ffffff';
    sCtx.font = 'bold 28px sans-serif';
    sCtx.textAlign = 'center';
    sCtx.fillText('STARBUCKS', 220, 48);
    sCtx.fillStyle = '#1e293b';
    sCtx.textAlign = 'left';
    sCtx.font = '16px monospace';
    sCtx.fillText('Store #14892 - Terminal B', 40, 110);
    sCtx.fillText('Date: 2026-11-11  07:34 AM', 40, 135);
    sCtx.fillText('================================', 40, 160);
    sCtx.fillText('1 Grande Caffe Latte       $5.65', 40, 200);
    sCtx.fillText('1 Bacon Gouda Sandwich     $5.95', 40, 235);
    sCtx.fillText('================================', 40, 275);
    sCtx.fillText('Subtotal:                 $11.60', 40, 310);
    sCtx.fillText('Tax:                       $0.93', 40, 340);
    sCtx.font = 'bold 20px monospace';
    sCtx.fillText('TOTAL:                    $12.53', 40, 385);
    const starUrl = starCanvas.toDataURL('image/jpeg', 0.9);

    // Add samples to store
    await window.store.addReceipt({
      type: 'image',
      fileName: 'Uber_Airport_Trip.jpg',
      dataUrl: uberUrl,
      thumbnailDataUrl: uberUrl,
      date: '2026-11-10',
      merchant: 'Uber',
      category: 'Transportation',
      paymentMethod: 'Corporate Card',
      amount: 37.75,
      notes: 'Rideshare from Airport to Client Hotel'
    });

    await window.store.addReceipt({
      type: 'image',
      fileName: 'Capital_Grille_Dinner.jpg',
      dataUrl: restUrl,
      thumbnailDataUrl: restUrl,
      date: '2026-11-10',
      merchant: 'The Capital Grille',
      category: 'Meals',
      paymentMethod: 'Corporate Card',
      amount: 212.48,
      notes: 'Client Dinner with Acme Corp VP'
    });

    await window.store.addReceipt({
      type: 'image',
      fileName: 'Starbucks_Airport.jpg',
      dataUrl: starUrl,
      thumbnailDataUrl: starUrl,
      date: '2026-11-11',
      merchant: 'Starbucks',
      category: 'Meals',
      paymentMethod: 'Corporate Card',
      amount: 12.53,
      notes: 'Breakfast on departure'
    });

    this.showToast('Demo receipts added', 'success');
  },
});
