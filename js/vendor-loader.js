/**
 * ExpenseSnap - Load big helper libraries only when they are needed.
 *
 * pdf-lib (making PDF reports), SheetJS (Excel export), qrcode and jsQR
 * (the old device-to-device Sync) used to load in <head> before the page
 * could appear, even on the sign-in page. Now each one is downloaded the
 * first time a feature asks for it:
 *   window.loadPdfLib()  window.loadXlsx()  window.loadQrCode()  window.loadJsQr()
 * Each returns a Promise that resolves when the library is ready.
 */
(function () {
  const loading = {};

  function loadScript(src, isLoaded) {
    if (isLoaded()) return Promise.resolve();
    if (!loading[src]) {
      loading[src] = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = () => resolve();
        script.onerror = () => {
          delete loading[src]; // allow a retry later (for example back online)
          script.remove();
          reject(new Error('Could not load ' + src + '. Check your connection and try again.'));
        };
        document.head.appendChild(script);
      });
    }
    return loading[src];
  }

  window.loadPdfLib = () => loadScript('vendor/pdf-lib.min.js', () => !!window.PDFLib);
  window.loadXlsx = () => loadScript('vendor/xlsx.full.min.js', () => !!window.XLSX);
  window.loadQrCode = () => loadScript('vendor/qrcode.min.js', () => !!window.QRCode);
  window.loadJsQr = () => loadScript('vendor/jsqr.min.js', () => !!window.jsQR);

  // A few seconds after the page has loaded, ask the service worker to save the
  // on-demand libraries for offline use (see sw.js, CACHE_LAZY_VENDOR).
  window.addEventListener('load', () => {
    setTimeout(() => {
      if (!('serviceWorker' in navigator)) return;
      navigator.serviceWorker.ready
        .then((reg) => { if (reg.active) reg.active.postMessage('CACHE_LAZY_VENDOR'); })
        .catch(() => {});
    }, 5000);
  });
})();
