// Service Worker for ExpenseSnap PWA
//
// How updates reach installed phones and PCs:
// - Our own files (the page, js/, css/, manifest) are fetched from the
//   network first, so a new deploy is used as soon as you are online.
//   The saved copy is only used when you are offline.
// - Big third-party libraries in vendor/ rarely change, so they are served
//   from the saved copy first.
// - When a new version of this file installs, it takes over right away,
//   deletes the old saved copies, and reloads any open ExpenseSnap tabs once
//   so old code never runs against the new page.
const APP_VERSION = '34';
const CACHE_NAME = 'expensesnap-v35';
// Tab and home-screen icons now have a solid light background (Dec 22, 2026).
// Changing this file makes installed apps save the new icons.
// Tab icon lines are now dark, and the gaps in the dial and the small
// rectangle stay open. The 16 px tab icon is removed; browsers scale the
// 32 px icon instead (Dec 22, 2026).
// Tab and home-screen icon files renamed to *-camera.png so phones and
// browsers fetch them instead of reusing a saved copy. The saved-copy name
// moves to expensesnap-v30 so the old saved icons are deleted. Settings
// shows v29, the released app version (Dec 22, 2026).
// Julio's receipt-scan design (dark green tile) replaces the camera icons and
// logos. Icon files are named *-receipt-scan.png and the one in-app logo is
// images/logo-receipt-scan.webp, so devices fetch them fresh. The saved-copy
// name moves to expensesnap-v31. Settings shows v30 (Dec 23, 2026).
// Removed the unused old receipt icon (icons/icon.svg) and the camera icons and
// logos (Dec 23, 2026). The saved-copy name moves to expensesnap-v32. Settings
// shows v31.
// Retired the old device-to-device Sync (public relay, QR pairing). The
// saved-copy name moves to expensesnap-v33. Settings shows v32 (Dec 23, 2026).
// Scan Green redesign: Libre Franklin replaces Figtree. The saved-copy name
// moves to expensesnap-v35. Settings shows v34 (Dec 23, 2026).
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './icons/favicon-32-receipt-scan.png',
  './icons/apple-touch-icon-receipt-scan.png',
  './icons/icon-192-receipt-scan.png',
  './icons/icon-512-receipt-scan.png',
  './icons/icon-192-maskable-receipt-scan.png',
  './icons/icon-512-maskable-receipt-scan.png',
  './images/logo-receipt-scan.webp',
  `./css/base.css?v=${APP_VERSION}`,
  `./css/receipts.css?v=${APP_VERSION}`,
  `./css/ledger.css?v=${APP_VERSION}`,
  `./css/pdf-report.css?v=${APP_VERSION}`,
  `./css/toggle-switch.css?v=${APP_VERSION}`,
  `./css/date-range.css?v=${APP_VERSION}`,
  `./css/modals.css?v=${APP_VERSION}`,
  `./css/responsive.css?v=${APP_VERSION}`,
  `./css/dark-mode.css?v=${APP_VERSION}`,
  `./css/motion-and-switch-dark.css?v=${APP_VERSION}`,
  `./css/phone-home.css?v=${APP_VERSION}`,
  `./css/phone-tabs.css?v=${APP_VERSION}`,
  `./css/phone-tab-receipts.css?v=${APP_VERSION}`,
  `./css/phone-tab-ledger.css?v=${APP_VERSION}`,
  `./css/phone-tab-pdf.css?v=${APP_VERSION}`,
  `./css/phone-tab-sheets.css?v=${APP_VERSION}`,
  `./css/phone-tab-settings.css?v=${APP_VERSION}`,
  `./css/theme.css?v=${APP_VERSION}`,
  `./js/boot.js?v=${APP_VERSION}`,
  `./js/pdfjs-loader.js?v=${APP_VERSION}`,
  `./js/store.js?v=${APP_VERSION}`,
  `./js/receipt-manager.js?v=${APP_VERSION}`,
  `./js/pdf-compiler.js?v=${APP_VERSION}`,
  `./js/spreadsheet-helper.js?v=${APP_VERSION}`,
  `./js/cloud-account.js?v=${APP_VERSION}`,
  `./js/app.js?v=${APP_VERSION}`,
  `./js/vendor-loader.js?v=${APP_VERSION}`,
  `./js/app-account.js?v=${APP_VERSION}`,
  `./js/app-phone.js?v=${APP_VERSION}`,
  `./js/app-receipts.js?v=${APP_VERSION}`,
  `./js/app-ledger.js?v=${APP_VERSION}`,
  `./js/app-pdf-report.js?v=${APP_VERSION}`,
  './vendor/pdfjs/pdf.min.js',
  './vendor/pdfjs/pdf.worker.min.js',
  './vendor/fonts/libre-franklin-latin.woff2',
  // Loaded on demand (js/vendor-loader.js). Saved here at install so they keep
  // working offline, but fetched one at a time, after the page has loaded, so
  // they never slow down the first visit (see the install handler).
];
const LAZY_VENDOR = [
  './vendor/pdf-lib.min.js',
  './vendor/xlsx.full.min.js'
];
// The 2 on-demand libraries live in their own saved copy that is NOT deleted
// when the app version changes, so PDF export and Excel export keep
// working offline right after an update. Its name follows the libraries
// themselves (a fingerprint of the files: the first 10 hex digits of the
// SHA-256 of `sha256sum` output for the LAZY_VENDOR files, in list order),
// not APP_VERSION: change it only
// when one of those files changes.
const VENDOR_CACHE_PREFIX = 'expensesnap-vendor-';
const VENDOR_CACHE_NAME = VENDOR_CACHE_PREFIX + 'ced2e905d4';

function isLazyVendor(url) {
  return LAZY_VENDOR.some((path) => url.pathname.endsWith(path.slice(1)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // cache: 'reload' skips the browser's own HTTP cache, so we never
      // save a stale copy of a file left over from the previous version.
      return cache.addAll(ASSETS_TO_CACHE.map((url) => new Request(url, { cache: 'reload' })));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const oldKeys = keys.filter((key) => key.startsWith('expensesnap-') && key !== CACHE_NAME);

    // Keep the on-demand libraries through the update: copy any saved in an
    // older app cache (or an older vendor cache) into the current vendor cache
    // before those old caches are deleted.
    const vendorCache = await caches.open(VENDOR_CACHE_NAME);
    for (const url of LAZY_VENDOR) {
      if (await vendorCache.match(url)) continue;
      for (const key of oldKeys) {
        // An older vendor cache means the library list changed: don't copy it yet (see below).
        if (key.startsWith(VENDOR_CACHE_PREFIX)) continue;
        const hit = await (await caches.open(key)).match(url);
        if (hit) {
          await vendorCache.put(url, hit);
          break;
        }
      }
    }

    // The library list changed (for example the QR libraries were dropped in
    // v32), so the vendor cache got a new name. Fetch the libraries fresh while
    // online, so a changed library is never kept stale. Only if that fails
    // (offline) copy them from the older vendor cache, so offline use still works.
    for (const url of LAZY_VENDOR) {
      if (await vendorCache.match(url)) continue;
      try {
        await vendorCache.add(new Request(url, { cache: 'reload' }));
        continue;
      } catch (e) { /* offline: fall back to the older vendor cache */ }
      for (const key of oldKeys) {
        if (!key.startsWith(VENDOR_CACHE_PREFIX)) continue;
        const hit = await (await caches.open(key)).match(url);
        if (hit) {
          await vendorCache.put(url, hit);
          break;
        }
      }
    }

    const toDelete = oldKeys.filter((key) => key !== VENDOR_CACHE_NAME);
    await Promise.all(toDelete.map((key) => caches.delete(key)));
    await self.clients.claim();

    // Upgrading from an older version: reload open windows once so they
    // stop running old code. Skipped on a first install.
    if (oldKeys.length > 0) {
      const windows = await self.clients.matchAll({ type: 'window' });
      windows.forEach((client) => {
        if ('navigate' in client) {
          client.navigate(client.url).catch(() => {});
        }
      });
    }
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
  // The page sends this a few seconds after it has loaded. Save the on-demand
  // libraries one at a time, so PDF reports and Excel export
  // still work offline, without competing with the first page load.
  if (event.data === 'CACHE_LAZY_VENDOR') {
    event.waitUntil((async () => {
      const cache = await caches.open(VENDOR_CACHE_NAME);
      for (const url of LAZY_VENDOR) {
        if (await cache.match(url)) continue;
        try {
          await cache.add(new Request(url, { cache: 'reload' }));
        } catch (e) {
          // Offline right now: it will be saved on a later visit, or when first used.
        }
      }
    })());
  }
});

function isVendorOrIcon(url) {
  return url.pathname.includes('/vendor/') || url.pathname.includes('/icons/');
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    // 'no-cache' asks the server whether the file changed (cheap with ETags)
    // instead of trusting a possibly stale copy in the HTTP cache.
    const fresh = await fetch(request, { cache: 'no-cache' });
    if (fresh && fresh.ok && fresh.type === 'basic') {
      // Pages are saved under one plain name, never with the address's ?query.
      cache.put(request.mode === 'navigate' ? './index.html' : request, fresh.clone());
    }
    return fresh;
  } catch (err) {
    const cached = (request.mode === 'navigate' ? null : await cache.match(request)) ||
      (request.mode === 'navigate' ? await cache.match('./index.html') || await cache.match('./') : null);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request, cacheName = CACHE_NAME) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  // Libraries saved by an older app version may still sit in the app cache.
  if (cacheName !== CACHE_NAME) {
    const older = await (await caches.open(CACHE_NAME)).match(request);
    if (older) return older;
  }
  const fresh = await fetch(request);
  if (fresh && fresh.ok && (fresh.type === 'basic' || fresh.type === 'cors')) {
    cache.put(request, fresh.clone());
  }
  return fresh;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Firebase's code for accounts (versioned files on Google's CDN): keep a
  // saved copy so a signed-in app still starts offline.
  if (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.origin !== self.location.origin) return; // let the browser handle other sites

  if (isLazyVendor(url)) {
    event.respondWith(cacheFirst(request, VENDOR_CACHE_NAME));
  } else if (isVendorOrIcon(url)) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(networkFirst(request));
  }
});
