// Runs before the first paint (loaded in <head>, not deferred).
// Phones (narrow or touch screen) open on the quick-capture home screen,
// so the full app never flashes first. Same rule as app.js PHONE_QUERY.
// (This used to be an inline <script>; it lives in a file now so the
// Content-Security-Policy can forbid all inline scripts.)
if (window.matchMedia && window.matchMedia('(max-width: 768px), (pointer: coarse)').matches) {
  document.documentElement.classList.add('is-phone', 'show-home');
}
// Theme before the first paint, so a dark-mode landing page doesn't flash light.
// Same rule as app.js initTheme().
try {
  var savedTheme = localStorage.getItem('expensesnap_theme');
  if (savedTheme === 'dark' || (!savedTheme && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
} catch (e) {}
// Signed out: paint the sign-in page first. A saved account id means this
// device is already signed in. app.js removes the class if accounts are not set up.
// On a phone this can sit next to show-home; the CSS hides the app until you sign in.
try {
  if (!localStorage.getItem('expensesnap_account_uid')) {
    document.documentElement.classList.add('show-sign-in');
  }
} catch (e) {}
// Leftovers from the old device-to-device Sync (removed in v32): its on/off
// choice, room code and device id. Nothing reads them now; clear them so
// they don't sit on the device. Wrapped so a blocked storage never stops startup.
try {
  ['expensesnap_sync_enabled', 'expensesnap_room_id', 'expensesnap_device_id'].forEach((k) => localStorage.removeItem(k));
} catch (e) {}
