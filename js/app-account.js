/**
 * ExpenseSnap - Account panel (sign in / sign out display). The sign-in logic itself is in js/cloud-account.js.
 *
 * These are methods of the ExpenseApp class from js/app.js, moved here to keep
 * each file about one screen. They are added to the class with
 * Object.assign(ExpenseApp.prototype, ...), so they work exactly as if they
 * were written inside the class. This file must load after js/app.js.
 */

Object.assign(ExpenseApp.prototype, {
  // --- Account (sign in / out). Logic lives in js/cloud-account.js ---
  setupAccount() {
    const am = window.accountManager;
    if (!am || !am.isConfigured()) {
      // Accounts are not set up: the app works on this device, with no sign-in page.
      document.documentElement.classList.remove('show-sign-in');
      const gate = document.getElementById('accountSignedOut');
      if (gate) gate.hidden = true;
      return;
    }

    const $ = (id) => document.getElementById(id);
    const say = (text, type = 'info') => {
      document.querySelectorAll('.js-account-message').forEach((el) => {
        el.textContent = text;
        el.dataset.type = type;
      });
    };
    const email = () => $('accountEmail').value;
    const password = () => $('accountPassword').value;
    const run = async (btn, work) => {
      btn.disabled = true;
      say('');
      try { await work(); } catch (err) { say(am.friendlyError(err), 'error'); } finally { btn.disabled = false; }
    };

    $('accountForm').addEventListener('submit', (e) => {
      e.preventDefault();
      run($('btnSignIn'), async () => { say('Signing in…'); await am.signIn(email(), password()); });
    });
    $('btnResetPassword').addEventListener('click', () => {
      if (!email().trim()) { say('Type your email address above first.', 'error'); return; }
      run($('btnResetPassword'), async () => {
        // Same answer whether or not the email has an account, so this
        // button can't be used to find out who uses ExpenseSnap.
        try {
          await am.resetPassword(email());
        } catch (err) {
          if (!['auth/user-not-found', 'auth/invalid-credential'].includes(err && err.code)) throw err;
        }
        say('If that email has an account, a link to set a new password is on its way.', 'success');
      });
    });
    $('btnSignOut').addEventListener('click', () => run($('btnSignOut'), () => am.signOut()));
    $('btnMoveLocal').addEventListener('click', () => {
      run($('btnMoveLocal'), async () => {
        const n = await am.moveLocalReceiptsIntoAccount();
        $('btnMoveLocal').hidden = true;
        say(`Moved ${n} receipt${n === 1 ? '' : 's'} into your account.`, 'success');
      });
    });

    if (am.isSignedIn()) {
      // The account replaces the old live relay Sync
      ['syncDeskHome', 'mSecSync', 'mSyncSlot'].forEach(id => { const el = $(id); if (el) el.hidden = true; });
      if (window.cloudSyncManager.isEnabled()) window.cloudSyncManager.setEnabled(false);
      am.localOnlyReceiptCount().then((n) => {
        if (n > 0) {
          $('btnMoveLocal').textContent = `Move ${n} receipt${n === 1 ? '' : 's'} from this device into my account`;
          $('btnMoveLocal').hidden = false;
        }
      });
    }
    am.onChange((s) => this.renderAccount(s));
  },

  renderAccount(s) {
    const $ = (id) => document.getElementById(id);
    const gate = $('accountSignedOut');
    if (gate) gate.hidden = s.signedIn;
    document.documentElement.classList.toggle('show-sign-in', !s.signedIn);
    const desk = $('accountDeskHome');
    const phoneSec = $('mAccountSection');
    if (desk) desk.hidden = !s.signedIn;
    if (phoneSec) phoneSec.hidden = !s.signedIn;
    $('accountSignedIn').hidden = !s.signedIn;
    $('accountWho').textContent = s.email;
    const labels = {
      connecting: 'Connecting…',
      synced: 'All receipts are saved to your account.',
      uploading: s.pending > 0 ? `Uploading ${s.pending} change${s.pending === 1 ? '' : 's'}…` : 'Uploading…',
      offline: 'Offline. Changes will upload when you\'re back online.',
      error: s.error || 'Something went wrong.'
    };
    $('accountStatus').textContent = labels[s.status] || '';
    $('accountStatus').dataset.status = s.status;
    if (s.error && s.status !== 'error') {
      document.querySelectorAll('.js-account-message').forEach((el) => {
        el.textContent = s.error;
        el.dataset.type = 'error';
      });
    }
    const note = $('mStorageNote');
    if (note) note.textContent = s.signedIn ? 'Saved to your account and on this device' : 'Receipts are saved on this device';
    if (s.signedIn) {
      const text = $('syncText');
      const badge = $('syncBadge');
      if (text) text.textContent = s.status === 'synced' ? 'Account' : s.status === 'offline' ? 'Offline' : 'Syncing…';
      if (badge) {
        badge.classList.toggle('synced', s.status === 'synced');
        badge.classList.toggle('online', false);
        badge.classList.toggle('syncing', s.status === 'connecting' || s.status === 'uploading');
      }
    }
  },
});
