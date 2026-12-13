/**
 * Android: on launch, a sheet when a newer release of this edition is out.
 * Update downloads the APK and opens Android's installer, which installs it
 * over this app (same signing key: chats and models stay).
 */
import React, {useEffect, useRef, useState} from 'react';
import {NativeModules, Platform, View} from 'react-native';
import DeviceInfo from 'react-native-device-info';
import * as RNFS from '@dr.pogodin/react-native-fs';
import {StyleSheet} from 'react-native-unistyles';

import {Button, Sheet, Text, type SheetHandle} from '../../ui/primitives';
import {findUpdate, type AvailableUpdate} from './check';

type Phase =
  | {kind: 'idle'}
  | {kind: 'downloading'; fraction: number}
  | {kind: 'failed'};

const native = NativeModules.AntiChatNative as
  | {
      updatesDir(): Promise<string>;
      installApk(path: string): Promise<'installer' | 'settings'>;
    }
  | undefined;

/** Waits this long after launch so the check never competes with start-up. */
const CHECK_DELAY_MS = 4000;

export function UpdatePrompt() {
  const sheet = useRef<SheetHandle>(null);
  const [update, setUpdate] = useState<AvailableUpdate | null>(null);
  const [phase, setPhase] = useState<Phase>({kind: 'idle'});
  const [apkPath, setApkPath] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android' || !native?.installApk) {
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      findUpdate(DeviceInfo.getVersion())
        .then(found => {
          if (live && found) {
            setUpdate(found);
          }
        })
        .catch(() => {});
    }, CHECK_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (update) {
      sheet.current?.present().catch(() => {});
    }
  }, [update]);

  if (!update || !native) {
    return null;
  }

  const install = async (path: string) => {
    const opened = await native.installApk(path);
    // Without the "install unknown apps" right, Android's setting opened;
    // the button stays so the user taps it again on the way back.
    if (opened === 'installer') {
      sheet.current?.dismiss().catch(() => {});
    }
  };

  const start = async () => {
    if (apkPath) {
      await install(apkPath).catch(() => setPhase({kind: 'failed'}));
      return;
    }
    setPhase({kind: 'downloading', fraction: 0});
    try {
      const dir = await native.updatesDir();
      const path = `${dir}/AntiChat-${update.version}.apk`;
      const job = RNFS.downloadFile({
        fromUrl: update.apkUrl,
        toFile: path,
        progressInterval: 250,
        progress: ({bytesWritten, contentLength}) =>
          setPhase({
            kind: 'downloading',
            fraction: contentLength > 0 ? bytesWritten / contentLength : 0,
          }),
      });
      const result = await job.promise;
      if (result.statusCode < 200 || result.statusCode >= 300) {
        throw new Error(`HTTP ${result.statusCode}`);
      }
      setApkPath(path);
      setPhase({kind: 'idle'});
      await install(path);
    } catch {
      setPhase({kind: 'failed'});
    }
  };

  const downloading = phase.kind === 'downloading';
  const label = downloading
    ? `Downloading… ${Math.round(phase.fraction * 100)}%`
    : apkPath
      ? 'Install'
      : phase.kind === 'failed'
        ? 'Try again'
        : 'Update';
  const megabytes = update.size ? ` · ${Math.round(update.size / 1e6)} MB` : '';

  return (
    <Sheet ref={sheet} testID="update-sheet" title="Update available">
      <Text variant="body" color="textSecondary" align="center">
        {`AntiChat ${update.version} is ready${megabytes}. Your chats and models stay.`}
      </Text>
      {phase.kind === 'failed' ? (
        <Text variant="footnote" color="danger" align="center">
          The download did not finish. Check your connection and try again.
        </Text>
      ) : null}
      <View style={styles.buttons}>
        <Button
          testID="update-now"
          label={label}
          disabled={downloading}
          fullWidth
          onPress={() => {
            start().catch(() => setPhase({kind: 'failed'}));
          }}
        />
        <Button
          testID="update-later"
          label="Later"
          variant="ghost"
          fullWidth
          disabled={downloading}
          onPress={() => sheet.current?.dismiss().catch(() => {})}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create(theme => ({
  buttons: {
    gap: theme.spacing.sm,
  },
}));
