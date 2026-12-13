import {newerVersion, pickUpdate} from '../check';

const release = (tag: string, assets: string[], extra = {}) => ({
  tag_name: tag,
  assets: assets.map(name => ({
    name,
    browser_download_url: `https://github.com/x/releases/download/${tag}/${name}`,
    size: 100,
  })),
  ...extra,
});

describe('updater', () => {
  it('compares versions part by part', () => {
    expect(newerVersion('1.0.10', '1.0.9')).toBe(true);
    expect(newerVersion('1.0.5', '1.0.5')).toBe(false);
    expect(newerVersion('1.0.4', '1.0.5')).toBe(false);
  });

  it('picks the newest stable Android release with an APK', () => {
    const releases = [
      release('android-v1.0.7', ['AntiChat.apk'], {prerelease: true}),
      release('android-v1.0.6', ['AntiChat.apk', 'AntiChat-1.0.6.apk']),
      release('ios-v1.0.9', ['AntiChat.ipa']),
      release('android-v1.0.5', ['AntiChat.apk']),
    ];
    expect(pickUpdate(releases, '1.0.5', 'android-v')).toMatchObject({
      version: '1.0.6',
      apkName: 'AntiChat-1.0.6.apk',
    });
    expect(pickUpdate(releases, '1.0.6', 'android-v')).toBeNull();
  });

  it('reads the Publik edition tags', () => {
    const releases = [
      release('v1.0.7', ['AntiChat-publik.apk', 'AntiChat.ipa']),
    ];
    expect(pickUpdate(releases, '1.0.6', 'v')?.apkName).toBe(
      'AntiChat-publik.apk',
    );
  });
});
