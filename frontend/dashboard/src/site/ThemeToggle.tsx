import { useState } from 'react';
import { applyTheme, currentTheme, type Theme } from './theme';

export default function ThemeToggle() {
  const [theme, setTheme] = useState(currentTheme);
  return <label className="theme-toggle theme-picker">
    <i aria-hidden="true" />
    <select aria-label="Color theme" value={theme} onChange={event => {
      const next = event.target.value as Theme;
      applyTheme(next);
      setTheme(next);
    }}>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
      <option value="cobalt">Cobalt</option>
    </select>
  </label>;
}
