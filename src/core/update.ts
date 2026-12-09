/** Zustand der Update-Prüfung, wie ihn die Oberfläche anzeigt. */
export interface UpdateState {
  /** neueste Version auf GitHub, falls neuer als die laufende */
  available: string | null;
  /** Windows: Update ist geladen und wird beim Neustart installiert */
  ready: boolean;
  /** Download-Fortschritt 0–100 (nur Windows) */
  progress: number | null;
  /** Seite zum Herunterladen (Mac und Fallback) */
  url: string | null;
  /** true: Die App installiert selbst (Windows), false: Download von Hand (Mac) */
  automatic: boolean;
  checkedAt: number | null;
  error: string | null;
}

export const EMPTY_UPDATE: UpdateState = { available: null, ready: false, progress: null, url: null, automatic: false, checkedAt: null, error: null };

/** Vergleicht „1.2.3“ mit „1.10.0“. Vorabversionen (1.2.3-beta) zählen als älter als 1.2.3. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [main, pre] = v.trim().replace(/^v/i, '').split('-', 2);
    return { nums: main!.split('.').map((n) => parseInt(n, 10) || 0), pre: pre ?? null };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre < y.pre ? -1 : 1;
}

export interface ReleaseInfo {
  tag_name: string;
  html_url: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: { name: string; browser_download_url: string }[];
}

/** Wählt aus einer GitHub-Release-Antwort die neue Version und den passenden Download. */
export function pickRelease(rel: ReleaseInfo, current: string, platform: string): { version: string; url: string } | null {
  if (rel.draft || rel.prerelease) return null;
  const version = rel.tag_name.replace(/^v/i, '');
  if (compareVersions(version, current) <= 0) return null;
  const ext = platform === 'darwin' ? '.dmg' : platform === 'win32' ? '.exe' : null;
  const asset = ext ? rel.assets?.find((a) => a.name.toLowerCase().endsWith(ext)) : undefined;
  return { version, url: asset?.browser_download_url ?? rel.html_url };
}
