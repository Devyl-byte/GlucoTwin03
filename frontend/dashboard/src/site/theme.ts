export type Theme = 'dark' | 'light';
export const THEME_KEY = 'glucotwin.theme';
export function applyTheme(theme: Theme) {
  const url = new URL(location.href);
  if (url.searchParams.has('theme')) {
    url.searchParams.set('theme', theme);
    history.replaceState(history.state, '', url);
  }
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* Theme works when storage is unavailable. */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#151718' : '#f2f6f5');
}
