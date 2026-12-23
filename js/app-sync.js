/**
 * ExpenseSnap - Device-to-device Sync screen: QR code, scanner, sync status. (Sync is off by default.)
 *
 * These are methods of the ExpenseApp class from js/app.js, moved here to keep
 * each file about one screen. They are added to the class with
 * Object.assign(ExpenseApp.prototype, ...), so they work exactly as if they
 * were written inside the class. This file must load after js/app.js.
 */

Object.assign(ExpenseApp.prototype, {
  renderQrCode() {
    const link = window.cloudSyncManager.getPairingLink();
    // The laptop layout shows a big QR code; the phone keeps a smaller one
    // under "Other ways to connect".
    const boxes = Array.from(document.querySelectorAll('.js-sync-qr'));
    // qrcode is loaded on first use (see js/vendor-loader.js). Only fetch it when
    // a QR box is actually on screen; draw again once it has loaded.
    if (!window.QRCode && window.loadQrCode && !this._qrCodeFailed &&
        boxes.some(box => box.getClientRects().length > 0)) {
      window.loadQrCode()
        .then(() => this.renderQrCode())
        .catch(() => {
          // Show the plain link this time, but let a later renderQrCode() call
          // (for example after coming back online) try loading qrcode again.
          this._qrCodeFailed = true;
          this.renderQrCode();
          this._qrCodeFailed = false;
        });
      return;
    }
    boxes.forEach(box => {
      const size = box.classList.contains('qr-code-large') ? 240 : 160;
      box.innerHTML = '';
      if (window.QRCode) {
        new window.QRCode(box, {
          text: link,
          width: size,
          height: size,
          colorDark: '#0f172a',
          colorLight: '#ffffff',
          correctLevel: window.QRCode.CorrectLevel.M
        });
      } else {
        const a = document.createElement('a');
        a.href = link;
        a.textContent = link;
        a.style.cssText = 'word-break: break-all; font-size: 0.8rem; color: var(--primary);';
        box.appendChild(a);
      }
    });

    document.querySelectorAll('.js-room-code').forEach(el => {
      el.textContent = window.cloudSyncManager.syncRoomId;
    });
  },

  // Phone (narrow or touch screen) leads with scanning; laptop leads with the QR code.
  setupSyncDeviceLayout() {
    const area = document.getElementById('syncPairingArea');
    if (!area || !window.matchMedia) return;
    const mq = window.matchMedia(PHONE_QUERY);
    const apply = () => { area.dataset.syncDevice = mq.matches ? 'phone' : 'laptop'; };
    apply();
    if (mq.addEventListener) mq.addEventListener('change', apply);
  },

  handleSyncStatusChange(status) {
    // Signed in to an account: the header badge shows the account status instead
    const accountOn = window.accountManager && window.accountManager.isSignedIn();
    const headerSyncText = accountOn ? null : document.getElementById('syncText');
    const headerSyncBadge = accountOn ? null : document.getElementById('syncBadge');

    if (headerSyncText) headerSyncText.textContent = status.label;

    const isSynced = status.peersCount > 0;
    const isLive = status.isLive;

    [headerSyncBadge].forEach(b => {
      if (!b) return;
      b.classList.toggle('synced', isSynced);
      b.classList.toggle('online', isLive && !isSynced);
      b.classList.toggle('syncing', status.status === 'connecting');
    });

    document.querySelectorAll('.js-room-code').forEach(el => { el.textContent = status.roomCode; });

    // Sync switch, warning, and pairing controls follow the on/off state
    const toggle = document.getElementById('toggleSync');
    if (toggle) toggle.checked = !!status.enabled;
    const hint = document.getElementById('syncToggleHint');
    if (hint) hint.textContent = status.enabled ? status.label : 'Off. Nothing is sent anywhere.';
    const pairing = document.getElementById('syncPairingArea');
    if (pairing) pairing.hidden = !status.enabled;
  },

  startQrScanner() {
    this.openModal('modalQrScanner');
    const video = document.getElementById('qrScannerVideo');
    const canvas = document.getElementById('qrScannerCanvas');
    const ctx = canvas.getContext('2d');
    this.scanningActive = true;
    // jsQR is the fallback scanner for browsers without BarcodeDetector.
    // Load it in the background (see js/vendor-loader.js).
    if (!window.jsQR && window.loadJsQr) window.loadJsQr().catch(() => {});

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.stopQrScanner();
      this.showToast('Camera not supported in this browser.', 'error');
      return;
    }

    navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } }
    }).then(stream => {
      this.scannerStream = stream;
      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      video.play();

      const scanFrame = async () => {
        if (!this.scanningActive) return;
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
          // 1. Try native BarcodeDetector if available
          if ('BarcodeDetector' in window) {
            try {
              if (!this.barcodeDetector) {
                this.barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
              }
              const codes = await this.barcodeDetector.detect(video);
              if (codes.length > 0) {
                this.handleScannedQr(codes[0].rawValue);
                return;
              }
            } catch (e) {}
          }

          // 2. Fallback to jsQR
          if (window.jsQR) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = window.jsQR(imgData.data, imgData.width, imgData.height, {
              inversionAttempts: "dontInvert"
            });
            if (code && code.data) {
              this.handleScannedQr(code.data);
              return;
            }
          }
        }
        requestAnimationFrame(scanFrame);
      };
      requestAnimationFrame(scanFrame);
    }).catch(err => {
      this.stopQrScanner();
      this.showToast('Camera error: ' + err.message, 'error');
    });
  },

  stopQrScanner() {
    this.scanningActive = false;
    if (this.scannerStream) {
      this.scannerStream.getTracks().forEach(t => t.stop());
      this.scannerStream = null;
    }
    this.closeModal('modalQrScanner');
  },

  handleScannedQr(rawData) {
    this.stopQrScanner();
    if (navigator.vibrate) {
      try { navigator.vibrate([60, 40, 60]); } catch (e) {}
    }

    let roomCode = rawData.trim();
    try {
      if (rawData.includes('?')) {
        const url = new URL(rawData, window.location.origin);
        const r = url.searchParams.get('room');
        if (r) roomCode = r;
      }
    } catch (e) {}

    try {
      window.cloudSyncManager.setRoomCode(roomCode);
    } catch (err) {
      this.showToast(err.message, 'error');
      return;
    }
    this.renderQrCode();
    this.showToast('Paired. This device joined the sync room.', 'success');
  },
});
