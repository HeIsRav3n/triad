// Theme boot: runs before the stylesheet so the saved theme applies
// with no flash. External file because CSP script-src is 'self' only.
// Direction C dark is default; first visit follows system preference.
(function () {
  try {
    var t = localStorage.getItem('triad-theme');
    if (t !== 'light' && t !== 'dark') {
      t = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    document.documentElement.dataset.theme = t;
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
