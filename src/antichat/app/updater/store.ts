/**
 * Android in-app updates, shared by the launch sheet and Settings → About:
 * checks at launch, when the app comes back after a while, and on request;
 * downloads the APK (checking it arrived whole) and hands it to Android's
 * installer. iOS updates through the App Store, TestFlight or AltStore.
 */
import {makeAutoObservable, runInAction} from 'mobx';
import {AppState, NativeModules, Platform} from 'react-native';

import {findUpdate, type AvailableUpdate} from './check';

type Native = {
  updatesDir(): Promise<string>;
  installApk(path: string): Promise<'installer' | 'settings'>;
  /** "package version" of an APK file, or null when Android cannot read it. */
  apkInfo?(path: string): Promise<string | null>;
};

export interface UpdaterDeps {
  native: Native | undefined;
  installedVersion: () => string;
  find: (installed: string) => Promise<AvailableUpdate | null>;
  /** Downloads `url` to `path`; resolves the size written. */
  download: (
    url: string,
    path: string,
    progress: (fraction: number) => void,
  ) => Promise<number>;
  remove: (path: string) => Promise<void>;
  onForeground: (listener: () => void) => void;
  now: () => number;
}

/** Waits this long after launch so the check never competes with start-up. */
export const CHECK_DELAY_MS = 4000;
/** Coming back to the app checks again once this long has passed. */
export const RECHECK_MS = 6 * 60 * 60 * 1000;

export class UpdaterStore {
  available: AvailableUpdate | null = null;
  checking = false;
  checkFailed = false;
  checkedAt = 0;
  downloading = false;
  fraction = 0;
  failed = false;
  /** Why the last download or install failed (diagnostics). */
  error: string | null = null;
  apkPath: string | null = null;
  /** Bumped whenever the sheet should show itself. */
  showRequest = 0;
  private waitingForPermission = false;
  private started = false;

  constructor(private readonly deps: UpdaterDeps) {
    makeAutoObservable<UpdaterStore, 'deps'>(
      this,
      {deps: false},
      {autoBind: true},
    );
  }

  get supported(): boolean {
    return !!this.deps.native;
  }

  /** Launch: check soon, and again when the app returns after a while. */
  start(delayMs = CHECK_DELAY_MS): void {
    if (!this.supported || this.started) {
      return;
    }
    this.started = true;
    setTimeout(() => {
      this.check().catch(() => {});
    }, delayMs);
    this.deps.onForeground(() => this.cameBack());
  }

  /** The app is in front again. */
  cameBack(): void {
    if (this.waitingForPermission && this.apkPath) {
      // Back from Android's "install unknown apps" setting: carry on.
      this.waitingForPermission = false;
      this.install(this.apkPath).catch(() => {});
      return;
    }
    if (
      !this.checking &&
      !this.downloading &&
      this.deps.now() - this.checkedAt >= RECHECK_MS
    ) {
      this.check().catch(() => {});
    }
  }

  /** Asks GitHub. A new version shows the sheet; so does a manual check. */
  async check({manual = false}: {manual?: boolean} = {}): Promise<void> {
    if (!this.supported || this.checking) {
      return;
    }
    this.checking = true;
    this.checkFailed = false;
    try {
      const found = await this.deps.find(this.deps.installedVersion());
      runInAction(() => {
        const fresh = !!found && found.version !== this.available?.version;
        if (fresh) {
          this.apkPath = null;
          this.failed = false;
        }
        this.available = found;
        this.checkedAt = this.deps.now();
        if (found && (fresh || manual)) {
          this.showRequest++;
        }
      });
    } catch {
      runInAction(() => {
        this.checkFailed = true;
      });
    } finally {
      runInAction(() => {
        this.checking = false;
      });
    }
  }

  /** Show the sheet for the known update. */
  show(): void {
    if (this.available) {
      this.showRequest++;
    }
  }

  /** Update: download (once) and open Android's installer. */
  async update(): Promise<void> {
    const update = this.available;
    const native = this.deps.native;
    if (!update || !native || this.downloading) {
      return;
    }
    if (this.apkPath) {
      await this.install(this.apkPath);
      return;
    }
    this.downloading = true;
    this.failed = false;
    this.fraction = 0;
    let path: string | null = null;
    try {
      path = `${await native.updatesDir()}/AntiChat-${update.version}.apk`;
      const written = await this.deps.download(update.apkUrl, path, fraction =>
        runInAction(() => {
          this.fraction = fraction;
        }),
      );
      if (update.size > 0 && written !== update.size) {
        // A cut-off file makes Android say it cannot read the package.
        throw new Error('incomplete download');
      }
      const info = native.apkInfo ? await native.apkInfo(path) : 'unchecked';
      if (
        !info ||
        (info !== 'unchecked' && !info.endsWith(` ${update.version}`))
      ) {
        throw new Error('Android cannot read the downloaded package');
      }
      const done = path;
      runInAction(() => {
        this.apkPath = done;
        this.downloading = false;
      });
      await this.install(done);
    } catch (error) {
      if (path) {
        await this.deps.remove(path).catch(() => {});
      }
      runInAction(() => {
        this.downloading = false;
        this.failed = true;
        this.error = String(error);
      });
    }
  }

  private async install(path: string): Promise<void> {
    try {
      const opened = await this.deps.native!.installApk(path);
      runInAction(() => {
        // Android's setting opened first: install on the way back.
        this.waitingForPermission = opened === 'settings';
      });
    } catch (error) {
      runInAction(() => {
        this.failed = true;
        this.error = String(error);
      });
    }
  }
}

/** The real phone's updater parts (also used by the self-test). */
export function platformDeps(): UpdaterDeps {
  const native =
    Platform.OS === 'android'
      ? (NativeModules.AntiChatNative as Native | undefined)
      : undefined;
  return {
    native: native?.installApk ? native : undefined,
    installedVersion: () =>
      require('react-native-device-info').default.getVersion(),
    find: installed => findUpdate(installed),
    download: async (url, path, progress) => {
      const RNFS = require('@dr.pogodin/react-native-fs');
      let lastError: unknown = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          // GitHub answers with a redirect to its file server; the
          // downloader follows it with a fixed 5 s connect limit, too short
          // on slow networks. Resolve it first, then fetch the file itself.
          let target = url;
          try {
            const head = await fetch(url, {method: 'HEAD'});
            if (head.ok && head.url) {
              target = head.url;
            }
          } catch {
            // Fall back to the redirecting address.
          }
          const result = await RNFS.downloadFile({
            fromUrl: target,
            toFile: path,
            progressInterval: 250,
            connectionTimeout: 30_000,
            readTimeout: 60_000,
            progress: ({bytesWritten, contentLength}: any) =>
              progress(contentLength > 0 ? bytesWritten / contentLength : 0),
          }).promise;
          if (result.statusCode < 200 || result.statusCode >= 300) {
            throw new Error(`HTTP ${result.statusCode}`);
          }
          return Number((await RNFS.stat(path)).size);
        } catch (error) {
          lastError = error;
          await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
        }
      }
      throw lastError;
    },
    remove: path => require('@dr.pogodin/react-native-fs').unlink(path),
    onForeground: listener => {
      AppState.addEventListener('change', state => {
        if (state === 'active') {
          listener();
        }
      });
    },
    now: () => Date.now(),
  };
}

let shared: UpdaterStore | null = null;

/** The app's one updater. */
export function updater(): UpdaterStore {
  shared ??= new UpdaterStore(platformDeps());
  return shared;
}
