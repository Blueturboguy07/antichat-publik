import {RECHECK_MS, UpdaterStore, type UpdaterDeps} from '../store';

const update = {
  version: '1.0.10',
  apkUrl: 'https://example.test/AntiChat-1.0.10.apk',
  apkName: 'AntiChat-1.0.10.apk',
  size: 1000,
};

function make(overrides: Partial<UpdaterDeps> = {}) {
  let clock = 1_000;
  let foreground: () => void = () => {};
  const installs: string[] = [];
  const removed: string[] = [];
  const installAnswers: Array<'installer' | 'settings'> = [];
  const deps: UpdaterDeps = {
    native: {
      updatesDir: async () => '/cache/updates',
      installApk: async path => {
        installs.push(path);
        return installAnswers.shift() ?? 'installer';
      },
    },
    installedVersion: () => '1.0.9',
    find: jest.fn(async () => update),
    download: async (_url, _path, progress) => {
      progress(1);
      return 1000;
    },
    remove: async path => {
      removed.push(path);
    },
    onForeground: listener => {
      foreground = listener;
    },
    now: () => clock,
    ...overrides,
  };
  const store = new UpdaterStore(deps);
  return {
    store,
    deps,
    installs,
    removed,
    installAnswers,
    comeBack: () => foreground(),
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe('UpdaterStore', () => {
  it('shows a new version once; coming back soon after does not nag', async () => {
    const {store, deps, comeBack, advance} = make();
    store.start(0);
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(store.available?.version).toBe('1.0.10');
    expect(store.showRequest).toBe(1);

    advance(60_000);
    comeBack();
    await Promise.resolve();
    expect(deps.find).toHaveBeenCalledTimes(1);
    expect(store.showRequest).toBe(1);
  });

  it('checks again when the app comes back after hours, without re-showing the same version', async () => {
    const {store, deps, advance} = make();
    await store.check();
    advance(RECHECK_MS);
    store.cameBack();
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(deps.find).toHaveBeenCalledTimes(2);
    expect(store.showRequest).toBe(1);
  });

  it('a manual check from Settings shows the sheet again, or says up to date', async () => {
    const {store} = make();
    await store.check();
    await store.check({manual: true});
    expect(store.showRequest).toBe(2);

    const upToDate = make({find: async () => null}).store;
    await upToDate.check({manual: true});
    expect(upToDate.available).toBeNull();
    expect(upToDate.checkedAt).toBeGreaterThan(0);
    expect(upToDate.showRequest).toBe(0);
  });

  it('reports a failed check instead of claiming up to date', async () => {
    const {store} = make({
      find: async () => {
        throw new Error('offline');
      },
    });
    await store.check();
    expect(store.checkFailed).toBe(true);
    expect(store.checkedAt).toBe(0);
  });

  it('downloads and opens the installer', async () => {
    const {store, installs} = make();
    await store.check();
    await store.update();
    expect(installs).toEqual(['/cache/updates/AntiChat-1.0.10.apk']);
    expect(store.failed).toBe(false);
  });

  it('throws away a cut-off download instead of handing it to Android', async () => {
    const {store, installs, removed} = make({download: async () => 400});
    await store.check();
    await store.update();
    expect(installs).toEqual([]);
    expect(removed).toEqual(['/cache/updates/AntiChat-1.0.10.apk']);
    expect(store.failed).toBe(true);
    expect(store.apkPath).toBeNull();
  });

  it('refuses a download Android cannot read, or one of another version', async () => {
    for (const answer of [null, 'ai.antichat.app 1.0.8']) {
      const {store, installs, deps} = make();
      deps.native!.apkInfo = async () => answer;
      await store.check();
      await store.update();
      expect(installs).toEqual([]);
      expect(store.failed).toBe(true);
    }
    const ok = make();
    ok.deps.native!.apkInfo = async () => 'ai.antichat.app 1.0.10';
    await ok.store.check();
    await ok.store.update();
    expect(ok.installs).toHaveLength(1);
  });

  it('carries on installing after the "install unknown apps" setting', async () => {
    const {store, installs, installAnswers, comeBack} = make();
    installAnswers.push('settings', 'installer');
    store.start(60_000);
    await store.check();
    await store.update();
    expect(installs).toHaveLength(1);

    comeBack(); // back from Android's setting
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(installs).toEqual([
      '/cache/updates/AntiChat-1.0.10.apk',
      '/cache/updates/AntiChat-1.0.10.apk',
    ]);
  });

  it('does nothing where in-app updates are not available (iOS)', async () => {
    const {store, deps} = make({native: undefined});
    store.start(0);
    await store.check({manual: true});
    expect(deps.find).not.toHaveBeenCalled();
    expect(store.supported).toBe(false);
  });
});
