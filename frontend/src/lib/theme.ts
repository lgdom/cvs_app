export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';

export function getStoredTheme(): ThemePreference {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // ignore
  }
  return 'system';
}

export function getResolvedTheme(pref: ThemePreference = getStoredTheme()): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function syncThemeColorMeta(pref: ThemePreference): void {
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length === 0) return;
  if (pref === 'system') {
    metas.forEach((m) => {
      const media = m.getAttribute('media') || '';
      if (media.includes('dark')) m.content = '#1B1B1F';
      else m.content = '#FFFFFF';
    });
  } else {
    const color = pref === 'dark' ? '#1B1B1F' : '#FFFFFF';
    metas.forEach((m) => {
      m.content = color;
    });
  }
}

export function applyThemePreference(pref: ThemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const content = pref === 'system' ? 'light dark' : pref;
  if (meta) meta.content = content;
  syncThemeColorMeta(pref);
  try {
    if (pref === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent('cvs:theme-change', { detail: pref }));
}

/** Two-state toggle following Modern Web Guidance: reverts to system when matching OS */
export function toggleThemeQuick(): ThemePreference {
  const currentResolved = getResolvedTheme();
  const target: 'light' | 'dark' = currentResolved === 'dark' ? 'light' : 'dark';
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const systemScheme: 'light' | 'dark' = systemDark ? 'dark' : 'light';
  const nextPref: ThemePreference = target === systemScheme ? 'system' : target;
  applyThemePreference(nextPref);
  return nextPref;
}
