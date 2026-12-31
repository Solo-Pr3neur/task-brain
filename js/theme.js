/** Light / dark: follows the device until you pick one here. Kept per device, never synced. */
const KEY = 'tb-theme';
const ORDER = ['auto', 'light', 'dark'];
const BAR = { light: '#EEF0EE', dark: '#16181B' };

export function currentTheme() {
  try { const v = localStorage.getItem(KEY); return ORDER.includes(v) ? v : 'auto'; } catch (e) { return 'auto'; }
}

export function applyTheme(theme = currentTheme()) {
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  // The phone's status bar: each tag answers one device setting, so a picked theme sets both.
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
    m.content = BAR[theme] || (m.media.includes('dark') ? BAR.dark : BAR.light);
  });
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = `Theme: ${theme}`;
}

export function cycleTheme() {
  const next = ORDER[(ORDER.indexOf(currentTheme()) + 1) % ORDER.length];
  try { localStorage.setItem(KEY, next); } catch (e) { /* private window: lasts until reload */ }
  applyTheme(next);
}
