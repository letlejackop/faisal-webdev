/**
 * Theme handling: light / dark / follow the system.
 *
 * The resolved theme is written to <html data-theme="light|dark">; all colours
 * are CSS custom properties keyed on that attribute (see css/tokens.css).
 * A tiny inline script in index.html applies the saved theme before first
 * paint, so there is no flash of the wrong theme while modules load.
 */

const systemDark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

/** 'system' | 'light' | 'dark' -> 'light' | 'dark' */
export function resolveTheme(preference) {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  return systemDark && systemDark.matches ? 'dark' : 'light';
}

export function applyTheme(preference) {
  const theme = resolveTheme(preference);
  const root = document.documentElement;
  root.dataset.theme = theme;
  // Keep the browser UI (mobile address bar) in tune with the surface colour.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#15181e' : '#ffffff');
  return theme;
}

/** Re-apply when the OS switches theme, but only while the user follows it. */
export function watchSystemTheme(getPreference) {
  if (!systemDark) return;
  systemDark.addEventListener('change', () => {
    if (getPreference() === 'system') applyTheme('system');
  });
}
