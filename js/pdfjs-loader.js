// Loads PDF.js (vendor/pdfjs, version 4.10.38) and exposes it as window.pdfjsLib.
// PDF.js 4 ships only as an ES module, so it has to be imported rather than
// loaded with a plain <script src>. This file is a module script: it is
// deferred, and it finishes before DOMContentLoaded, which is when the app starts.
import * as pdfjsLib from '../vendor/pdfjs/pdf.min.js';

// The worker is a second module file. The page's Content-Security-Policy allows
// workers from this same site (worker-src 'self').
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;
window.pdfjsLib = pdfjsLib;
