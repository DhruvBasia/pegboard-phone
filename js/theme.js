// Runs before the page paints, so a dark phone never flashes white.
(() => {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const read = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
  const apply = () => {
    const now = read() || (dark.matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = now;
    document.querySelector('meta[name=theme-color]').content = now === 'dark' ? '#121419' : '#f4f5f7';
  };
  dark.addEventListener('change', apply);
  window.setTheme = value => { try { value ? localStorage.setItem('theme', value) : localStorage.removeItem('theme'); } catch { /* fine */ } apply(); };
  window.chosenTheme = () => read() || 'auto';
  apply();
})();
