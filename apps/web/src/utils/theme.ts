export type ThemeMode = 'light' | 'dark';

export function getThemeStorageKey(userId?: number | string | null): string {
  return userId !== undefined && userId !== null && String(userId).trim() !== ''
    ? `hiin_theme_user_${userId}`
    : 'hiin_theme';
}

export function getStoredTheme(userId?: number | string | null): ThemeMode {
  try {
    const perUser = localStorage.getItem(getThemeStorageKey(userId));
    if (perUser === 'dark' || perUser === 'light') return perUser;
    const fallback = localStorage.getItem('hiin_theme');
    return fallback === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
}

export function setUserTheme(userId: number | string | null | undefined, theme: ThemeMode): void {
  applyTheme(theme);
  try {
    localStorage.setItem(getThemeStorageKey(userId), theme);
    localStorage.setItem('hiin_theme', theme);
  } catch {
    /* ignore storage errors */
  }
}
