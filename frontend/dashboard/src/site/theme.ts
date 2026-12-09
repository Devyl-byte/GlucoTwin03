export type Theme = 'dark' | 'light' | 'cobalt';
export const THEME_KEY = 'glucotwin.theme';

export function currentTheme(): Theme {
  const { palette, theme } = document.documentElement.dataset;
  return palette === 'cobalt' ? 'cobalt' : theme === 'light' ? 'light' : 'dark';
}

export function applyTheme(theme: Theme) {
  const url = new URL(location.href);
  if (url.searchParams.has('theme')) {
    url.searchParams.set('theme', theme);
    history.replaceState(history.state, '', url);
  }
  const scheme = theme === 'dark' ? 'dark' : 'light';
  const root = document.documentElement;
  root.dataset.theme = scheme;
  root.dataset.palette = theme;
  root.style.colorScheme = scheme;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* Theme works without storage. */ }
  const chrome = { dark: '#151718', light: '#f2f6f5', cobalt: '#f6f5ef' };
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', chrome[theme]);
}
