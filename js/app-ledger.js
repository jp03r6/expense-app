/**
 * ExpenseSnap - Ledger screen (spreadsheet view), laptop and phone.
 *
 * These are methods of the ExpenseApp class from js/app.js, moved here to keep
 * each file about one screen. They are added to the class with
 * Object.assign(ExpenseApp.prototype, ...), so they work exactly as if they
 * were written inside the class. This file must load after js/app.js.
 */

Object.assign(ExpenseApp.prototype, {
  // ---- Phone Ledger: totals card, category breakdown, short rows ----
  setupPhoneLedger() {
    document.getElementById('mLedExport').addEventListener('click', () => {
      const range = this._computeRange();
      const rows = this._receiptsInRange(range);
      const total = rows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
      document.getElementById('mExpTitle').textContent = `Export ${rows.length} ${rows.length === 1 ? 'receipt' : 'receipts'}`;
      document.getElementById('mExpSub').textContent = `${range.label} · ${this._money(total)}`;
      document.getElementById('mExpXlsxName').textContent = `${this._exportMeta(range).fileBase}.xlsx`;
      this.openModal('modalExport');
    });
    // The sheet runs the same export code as the laptop buttons
    [['mExpCopy', 'btnCopyExcel'], ['mExpXlsx', 'btnExportXlsx'], ['mExpCsv', 'btnExportCsv']].forEach(([phoneId, deskId]) => {
      document.getElementById(phoneId).addEventListener('click', () => {
        this.closeModal('modalExport');
        document.getElementById(deskId).click();
      });
    });
    document.getElementById('mLedList').addEventListener('click', (e) => {
      const row = e.target.closest('[data-id]');
      if (!row) return;
      const r = this.allReceipts.find(x => String(x.id) === row.dataset.id);
      if (r) this.openEditReceipt(r, 'Edit receipt');
    });
  },

  renderPhoneLedger(range, rows) {
    const list = document.getElementById('mLedList');
    if (!list) return;
    const labels = window.expenseLabels;
    const total = rows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
    document.getElementById('mLedLabel').textContent = `${range.label} · ${rows.length} ${rows.length === 1 ? 'receipt' : 'receipts'}`;
    document.getElementById('mLedTotal').textContent = this._money(total);
    document.getElementById('mLedExport').disabled = rows.length === 0;

    const byCat = new Map();
    rows.forEach(r => {
      const c = labels.displayCategory(r.category);
      byCat.set(c, (byCat.get(c) || 0) + (parseFloat(r.amount) || 0));
    });
    const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
    const max = cats.length ? cats[0][1] : 0;
    document.getElementById('mLedBars').innerHTML = cats.map(([c, amt]) => {
      const pct = max > 0 ? Math.max(2, Math.round((amt / max) * 100)) : 0;
      return `<span>${this._escape(c)}</span><span class="bar" aria-hidden="true"><i data-w="${pct}"></i></span><span class="amt">${this._money(amt)}</span>`;
    }).join('');
    // Bar widths are set with the style API: a style="" attribute in markup is blocked by the CSP.
    document.querySelectorAll('#mLedBars i[data-w]').forEach(bar => { bar.style.width = bar.dataset.w + '%'; });

    const empty = document.getElementById('mLedEmpty');
    document.getElementById('mLedRowsWrap').hidden = rows.length === 0;
    empty.hidden = rows.length !== 0;
    if (!rows.length) {
      empty.innerHTML = '<svg class="empty-ic" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M72,104a8,8,0,0,1,8-8h96a8,8,0,0,1,0,16H80A8,8,0,0,1,72,104Zm8,40h96a8,8,0,0,0,0-16H80a8,8,0,0,0,0,16ZM232,56V208a8,8,0,0,1-11.58,7.15L192,200.94l-28.42,14.21a8,8,0,0,1-7.16,0L128,200.94,99.58,215.15a8,8,0,0,1-7.16,0L64,200.94,35.58,215.15A8,8,0,0,1,24,208V56A16,16,0,0,1,40,40H216A16,16,0,0,1,232,56Zm-16,0H40V195.06l20.42-10.22a8,8,0,0,1,7.16,0L96,199.06l28.42-14.22a8,8,0,0,1,7.16,0L160,199.06l28.42-14.22a8,8,0,0,1,7.16,0L216,195.06Z"/></svg>' + (this.allReceipts.length === 0
        ? '<b>No receipts yet</b><span>Add receipts and they show up here as a spreadsheet.</span>'
        : `<b>Nothing in ${this._escape(range.label)}</b><span>Pick another range above.</span>`);
    }

    // Newest first on the phone; exports stay oldest first
    list.innerHTML = [...rows].reverse().map(r => {
      let m = '', d = '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) {
        const [y, mo, da] = r.date.split('-').map(Number);
        m = new Date(y, mo - 1, da).toLocaleDateString('en-US', { month: 'short' });
        d = String(da);
      }
      const label = this._receiptLabel(r);
      const meta = [labels.displayCategory(r.category), labels.displayPayment(r.paymentMethod)];
      return `<button type="button" class="mt-row" data-id="${this._escape(String(r.id))}" aria-label="${this._escape(`Edit ${label}, ${this._money(r.amount)}`)}">` +
        `<span class="mt-date" aria-hidden="true"><span class="m">${this._escape(m)}</span><span class="d">${this._escape(d || '–')}</span></span>` +
        `<span class="mt-row-t"><b>${this._escape(label)}</b><small>${this._escape(meta.join(' · '))}</small></span>` +
        `<span class="mt-money">${this._money(r.amount)}</span></button>`;
    }).join('');
  },

  renderLedgerTable() {
    const tbody = document.getElementById('ledgerTableBody');
    tbody.innerHTML = '';

    // Same date range as the PDF tab, oldest first
    const range = this._computeRange();
    const rows = this._receiptsInRange(range);
    this.renderPhoneLedger(range, rows);
    const total = rows.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
    ['btnCopyExcel', 'btnExportXlsx', 'btnExportCsv'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = rows.length === 0;
    });

    if (rows.length === 0) {
      const msg = this.allReceipts.length === 0
        ? 'No receipts added yet. Add receipts to automatically generate your spreadsheet.'
        : `No receipts dated ${this._escape(range.label)}. Pick another range above.`;
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="ledger-empty">
            ${msg}
          </td>
        </tr>
      `;
      return;
    }

    rows.forEach((r, idx) => {
      const tr = document.createElement('tr');
      const catSlug = this._categorySlug(r.category);
      tr.className = `cat-${catSlug}`;
      tr.innerHTML = `
        <td class="td-index">${idx + 1}</td>
        <td>
          <img class="table-thumb" src="${this._safeImg(r.thumbnailDataUrl || r.dataUrl)}" alt="Thumb" title="Click to view">
        </td>
        <td>
          <input type="date" class="table-input" value="${this._escape(r.date || '')}" data-field="date">
        </td>
        <td>
          <select class="table-input cat-select cat-${catSlug}" data-field="category">
            ${this._optionsHtml(window.expenseLabels.CATEGORIES, r.category, window.expenseLabels.canonicalCategory)}
          </select>
        </td>
        <td>
          <select class="table-input" data-field="paymentMethod">
            ${this._optionsHtml(window.expenseLabels.PAYMENTS, r.paymentMethod, window.expenseLabels.canonicalPayment)}
          </select>
        </td>
        <td>
          <input type="number" step="0.01" class="table-input table-amount" value="${(parseFloat(r.amount) || 0).toFixed(2)}" data-field="amount">
        </td>
        <td>
          <input type="text" class="table-input" value="${this._escape(r.notes || '')}" data-field="notes" placeholder="Notes...">
        </td>
        <td>
          <button class="btn btn-danger-soft btn-sm btn-icon btn-table-del" type="button" aria-label="Delete receipt"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M216,48H176V40a24,24,0,0,0-24-24H104A24,24,0,0,0,80,40v8H40a8,8,0,0,0,0,16h8V208a16,16,0,0,0,16,16H192a16,16,0,0,0,16-16V64h8a8,8,0,0,0,0-16ZM96,40a8,8,0,0,1,8-8h48a8,8,0,0,1,8,8v8H96Zm96,168H64V64H192ZM112,104v64a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Zm48,0v64a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Z"/></svg></button>
        </td>
      `;

      // Zoom click
      tr.querySelector('.table-thumb').addEventListener('click', () => {
        document.getElementById('zoomTitle').textContent = `${this._receiptLabel(r)} - $${(parseFloat(r.amount) || 0).toFixed(2)}`;
        document.getElementById('zoomImg').src = r.dataUrl || r.thumbnailDataUrl;
        this.openModal('modalZoom');
      });

      // Inline auto-save for table edits
      tr.querySelectorAll('.table-input').forEach(input => {
        input.addEventListener('change', async (e) => {
          const field = e.target.getAttribute('data-field');
          let val = e.target.value;
          if (field === 'amount') val = parseFloat(val) || 0;

          const updated = await window.store.updateReceipt(r.id, { [field]: val });
          this.showToast('Ledger updated', 'info');
        });
      });

      // Delete from table
      tr.querySelector('.btn-table-del').addEventListener('click', async () => {
        if (confirm(`Remove this receipt?`)) {
          await window.store.deleteReceipt(r.id);
        }
      });

      tbody.appendChild(tr);
    });
  },
});
