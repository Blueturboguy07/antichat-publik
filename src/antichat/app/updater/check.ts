/**
 * Android in-app updates: the newest release of this edition on GitHub,
 * compared with the installed version. iOS updates through the App Store.
 */
import {UPDATE_SOURCE} from './source';

export interface AvailableUpdate {
  version: string;
  apkUrl: string;
  apkName: string;
  size: number;
}

/** "1.0.10" > "1.0.9"; missing parts count as 0. */
export function newerVersion(candidate: string, installed: string): boolean {
  const a = candidate.split('.').map(part => parseInt(part, 10) || 0);
  const b = installed.split('.').map(part => parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) {
      return (a[i] ?? 0) > (b[i] ?? 0);
    }
  }
  return false;
}

interface Release {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: Array<{name?: string; browser_download_url?: string; size?: number}>;
}

/** The newest stable release with an APK, if it is newer than `installed`. */
export function pickUpdate(
  releases: Release[],
  installed: string,
  tagPrefix = UPDATE_SOURCE.tagPrefix,
): AvailableUpdate | null {
  let best: AvailableUpdate | null = null;
  for (const release of releases) {
    const tag = release.tag_name ?? '';
    if (release.draft || release.prerelease || !tag.startsWith(tagPrefix)) {
      continue;
    }
    const version = tag.slice(tagPrefix.length);
    if (!/^\d+(\.\d+)*$/.test(version)) {
      continue;
    }
    const apks = (release.assets ?? []).filter(
      asset =>
        asset.name?.toLowerCase().endsWith('.apk') &&
        asset.browser_download_url,
    );
    // Prefer the versioned file name when a release carries two copies.
    const apk = apks.find(asset => asset.name?.includes(version)) ?? apks[0];
    if (!apk || (best && !newerVersion(version, best.version))) {
      continue;
    }
    best = {
      version,
      apkUrl: apk.browser_download_url!,
      apkName: apk.name!,
      size: apk.size ?? 0,
    };
  }
  return best && newerVersion(best.version, installed) ? best : null;
}

export async function findUpdate(
  installed: string,
  doFetch: typeof fetch = fetch,
): Promise<AvailableUpdate | null> {
  const answer = await doFetch(
    `https://api.github.com/repos/${UPDATE_SOURCE.repo}/releases?per_page=15`,
    {headers: {Accept: 'application/vnd.github+json'}},
  );
  if (!answer.ok) {
    throw new Error(`GitHub answered ${answer.status}`);
  }
  const releases = (await answer.json()) as Release[];
  return Array.isArray(releases) ? pickUpdate(releases, installed) : null;
}
