/**
 * Android: the "Update available" sheet. Update downloads the APK and opens
 * Android's installer, which installs it over this app (same signing key:
 * chats and models stay). State lives in the shared updater store.
 */
import React, {useEffect, useRef} from 'react';
import {View} from 'react-native';
import {observer} from 'mobx-react';
import {StyleSheet} from 'react-native-unistyles';

import {Button, Sheet, Text, type SheetHandle} from '../../ui/primitives';
import {updater} from './store';

export const UpdatePrompt = observer(function UpdatePromptView() {
  const store = updater();
  const sheet = useRef<SheetHandle>(null);

  useEffect(() => {
    store.start();
  }, [store]);

  useEffect(() => {
    if (store.showRequest > 0) {
      sheet.current?.present().catch(() => {});
    }
  }, [store.showRequest]);

  const update = store.available;
  if (!store.supported || !update) {
    return null;
  }

  const label = store.downloading
    ? `Downloading… ${Math.round(store.fraction * 100)}%`
    : store.apkPath
      ? 'Install'
      : store.failed
        ? 'Try again'
        : 'Update';
  const megabytes = update.size ? ` · ${Math.round(update.size / 1e6)} MB` : '';

  return (
    <Sheet ref={sheet} testID="update-sheet" title="Update available">
      <Text variant="body" color="textSecondary" align="center">
        {`AntiChat ${update.version} is ready${megabytes}. Your chats and models stay.`}
      </Text>
      {store.failed ? (
        <Text variant="footnote" color="danger" align="center">
          The download did not finish. Check your connection and space, and try
          again.
        </Text>
      ) : null}
      <View style={styles.buttons}>
        <Button
          testID="update-now"
          label={label}
          disabled={store.downloading}
          fullWidth
          onPress={() => {
            store.update().catch(() => {});
          }}
        />
        <Button
          testID="update-later"
          label="Later"
          variant="ghost"
          fullWidth
          disabled={store.downloading}
          onPress={() => sheet.current?.dismiss().catch(() => {})}
        />
      </View>
    </Sheet>
  );
});

const styles = StyleSheet.create(theme => ({
  buttons: {
    gap: theme.spacing.sm,
  },
}));
