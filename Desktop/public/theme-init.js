// Apply the saved interface theme before the first paint, independently of artwork.
(function () {
 var theme = 'light';
 try { if (localStorage.getItem('poster-studio-theme') === 'dark') theme = 'dark'; } catch (_) {}
 document.documentElement.dataset.theme = theme;
 var meta = document.querySelector('meta[name="theme-color"]');
 if (meta) meta.setAttribute('content', theme === 'light' ? '#ffffff' : '#111315');
})();
