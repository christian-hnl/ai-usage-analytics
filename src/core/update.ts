/** Zustand der Update-Prüfung, wie ihn die Oberfläche anzeigt. */
export interface UpdateState {
  /** neueste Version auf GitHub, falls neuer als die laufende */
  available: string | null;
  /** Update ist geladen und wird beim Neustart installiert */
  ready: boolean;
  /** Download-Fortschritt 0–100 */
  progress: number | null;
  /** Seite zum Herunterladen (Mac und Fallback) */
  url: string | null;
  /** true: Die App installiert selbst (Windows, Mac per ZIP), false: Download von Hand */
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
  assets?: { name: string; browser_download_url: string; digest?: string | null; size?: number }[];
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

/** Mac-Update ohne Apple-Signatur: ZIP der App plus SHA-256, das GitHub zu jedem Asset liefert. */
export interface MacPackage {
  version: string;
  url: string;
  sha256: string;
  size: number;
}

export const MAC_ZIP_SUFFIX = '-mac.zip';

export function pickMacPackage(rel: ReleaseInfo, current: string): MacPackage | null {
  if (rel.draft || rel.prerelease) return null;
  const version = rel.tag_name.replace(/^v/i, '');
  if (compareVersions(version, current) <= 0) return null;
  const asset = rel.assets?.find((a) => a.name.toLowerCase().endsWith(MAC_ZIP_SUFFIX));
  const sha = /^sha256:([0-9a-f]{64})$/i.exec(asset?.digest ?? '')?.[1];
  if (!asset || !sha || !asset.size) return null;
  // Nur Downloads aus dem GitHub-Release selbst annehmen.
  if (!asset.browser_download_url.startsWith('https://github.com/')) return null;
  return { version, url: asset.browser_download_url, sha256: sha.toLowerCase(), size: asset.size };
}
