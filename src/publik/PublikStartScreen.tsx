// publik edition: first run's choice in place of AntiChat's pick screen. A
// signed-in person can start at once on a publik cloud model (new accounts get
// free credit, nothing to download), or download the model picked for this
// phone, which works offline and keeps every chat on the phone.
import React from 'react';
import {ActivityIndicator, ScrollView, View} from 'react-native';
import {observer} from 'mobx-react';
import {StyleSheet, useUnistyles} from 'react-native-unistyles';

import type {ModelView} from '../antichat/contracts';
import {useT} from '../antichat/locales';
import {fitOf, formatBytes, phoneName} from '../antichat/ui/models';
import {Button, Icon, PressableScale, Text} from '../antichat/ui/primitives';
import {publikCloud} from './cloud';
import {MODELS} from './publik';

export const START_COPY = {
  title: 'How do you want to start?',
  subtitle: 'You can switch any time in the model menu.',
  cloudTitle: 'publik cloud',
  cloudLine:
    'Start now, free: new accounts get credit. Bigger models, works on any phone, nothing to download.',
  cloudButton: 'Start with publik cloud',
  phoneTitle: 'On this phone',
  phoneLine: 'Works offline; chats never leave the phone.',
  phoneTooBig:
    'This phone does not have enough free memory for a good model. publik cloud works on it.',
  phoneButton: 'Download to this phone',
  other: 'Other models',
  checking: 'Checking this phone…',
};

/** The cloud tier a new person starts on: publik's default level. */
export const START_MODEL = MODELS.balanced;

export interface PublikStartScreenProps {
  /** The app's pick for this phone; undefined while the phone is checked. */
  model?: ModelView;
  name?: string;
  /** Goes on to AntiChat's setup screen (extras, then the downloads). */
  onDownload: () => void;
  /** Opens the model store. */
  onOther: () => void;
  /** Cloud chosen: first run ends without a download. */
  onCloud: () => void;
}

export const PublikStartScreen = observer(function Start({
  model,
  name,
  onDownload,
  onOther,
  onCloud,
}: PublikStartScreenProps) {
  const {theme} = useUnistyles();
  const t = useT();
  // The same line as AntiChat's pick card ("Best for this phone · 2.3 GB · fast").
  const device = phoneName();
  const size = model ? formatBytes(model.downloadBytes) : '';
  const speed =
    model && fitOf(model) === 'great'
      ? t('pick.speedGreat')
      : t('pick.speedOk');
  const line = device
    ? t('pick.lineDevice', {device, size, speed})
    : t('pick.lineGeneric', {size, speed});
  const signedIn = publikCloud.key !== null;
  const tooBig = model ? fitOf(model) === 'too_large' : false;
  const startCloud = () => {
    publikCloud.select(START_MODEL);
    onCloud();
  };
  return (
    <View testID="pick" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text
          variant="largeTitle"
          align="center"
          accessibilityRole="header"
          style={styles.title}>
          {START_COPY.title}
        </Text>
        <Text color="textSecondary" align="center">
          {START_COPY.subtitle}
        </Text>

        <View testID="publik-start-cloud" style={styles.card}>
          <View style={styles.badge}>
            <Icon name="web" size={22} color="onAccentSoft" />
          </View>
          <Text variant="title" align="center">
            {START_COPY.cloudTitle}
          </Text>
          <Text variant="footnote" color="textSecondary" align="center">
            {START_COPY.cloudLine}
          </Text>
          <Button
            testID="publik-start-cloud-button"
            label={START_COPY.cloudButton}
            size="lg"
            fullWidth
            disabled={!signedIn}
            onPress={startCloud}
          />
        </View>

        <View testID="pick-card" style={styles.card}>
          <View style={styles.badge}>
            <Icon name="phone" size={22} color="onAccentSoft" />
          </View>
          <Text variant="title" align="center">
            {START_COPY.phoneTitle}
            {model && !tooBig ? `: ${name ?? model.displayName}` : ''}
          </Text>
          {model ? (
            tooBig ? (
              <Text variant="footnote" color="textSecondary" align="center">
                {START_COPY.phoneTooBig}
              </Text>
            ) : (
              <>
                <Text
                  testID="pick-line"
                  variant="footnote"
                  color="textSecondary"
                  align="center">
                  {line}
                </Text>
                <Text variant="footnote" color="textTertiary" align="center">
                  {START_COPY.phoneLine}
                </Text>
              </>
            )
          ) : (
            <View style={styles.checking}>
              <ActivityIndicator color={theme.colors.textSecondary} />
              <Text variant="footnote" color="textSecondary">
                {START_COPY.checking}
              </Text>
            </View>
          )}
          {model && !tooBig ? (
            <Button
              testID="pick-download"
              label={START_COPY.phoneButton}
              variant="secondary"
              size="lg"
              fullWidth
              onPress={onDownload}
            />
          ) : null}
        </View>

        <PressableScale
          testID="pick-other"
          accessibilityRole="button"
          accessibilityLabel={START_COPY.other}
          hitSlop={12}
          onPress={onOther}
          style={styles.other}>
          <Text variant="footnote" color="textSecondary">
            {START_COPY.other}
          </Text>
        </PressableScale>
      </ScrollView>
    </View>
  );
});

const styles = StyleSheet.create((theme, rt) => ({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.background,
    paddingTop: rt.insets.top,
    paddingBottom: Math.max(rt.insets.bottom, theme.spacing.lg),
  },
  body: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.xxl,
    paddingVertical: theme.spacing.xl,
  },
  title: {
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  card: {
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xl,
    borderRadius: theme.radii.xl,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surface,
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.accentSoft,
  },
  checking: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  other: {
    alignSelf: 'center',
    paddingVertical: theme.spacing.sm,
  },
}));
