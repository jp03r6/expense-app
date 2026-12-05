// Runs before the first paint (loaded in <head>, not deferred).
// Phones (narrow or touch screen) open on the quick-capture home screen,
// so the full app never flashes first. Same rule as app.js PHONE_QUERY.
// (This used to be an inline <script>; it lives in a file now so the
// Content-Security-Policy can forbid all inline scripts.)
if (window.matchMedia && window.matchMedia('(max-width: 768px), (pointer: coarse)').matches) {
  document.documentElement.classList.add('is-phone', 'show-home');
}
