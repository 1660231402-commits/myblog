export type ThemeName = 'light' | 'sepia' | 'dark';

export const THEME_KEY = 'blog:theme';
export const FONT_KEY = 'blog:font-scale';

export const FONT_SCALES = [0.94, 1, 1.1] as const;
const DEFAULT_FONT_INDEX = 1;

export function isThemeName(value: string | null): value is ThemeName {
  return value === 'light' || value === 'sepia' || value === 'dark';
}

export function getStoredTheme(fallback: ThemeName): ThemeName {
  if (typeof localStorage === 'undefined') return fallback;
  const stored = localStorage.getItem(THEME_KEY);
  return isThemeName(stored) ? stored : fallback;
}

export function applyTheme(theme: ThemeName): void {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
}

export function getFontIndex(): number {
  if (typeof localStorage === 'undefined') return DEFAULT_FONT_INDEX;
  const raw = Number(localStorage.getItem(FONT_KEY));
  return Number.isInteger(raw) && raw >= 0 && raw < FONT_SCALES.length
    ? raw
    : DEFAULT_FONT_INDEX;
}

export function applyFontIndex(index: number): void {
  const safe = Math.min(Math.max(index, 0), FONT_SCALES.length - 1);
  document.documentElement.style.setProperty('--read-scale', String(FONT_SCALES[safe]));
  localStorage.setItem(FONT_KEY, String(safe));
}

/** 阅读位置记忆：按路径存滚动百分比 */
export function saveScroll(path: string, ratio: number): void {
  try {
    sessionStorage.setItem(`blog:scroll:${path}`, ratio.toFixed(3));
  } catch {
    /* 忽略隐私模式下的写入失败 */
  }
}

export function restoreScroll(path: string): number | null {
  try {
    const raw = sessionStorage.getItem(`blog:scroll:${path}`);
    if (!raw) return null;
    const ratio = Number(raw);
    return Number.isFinite(ratio) ? ratio : null;
  } catch {
    return null;
  }
}
