import React, {useEffect, useState} from 'react';
import {Image, View} from 'react-native';
import {SvgXml} from 'react-native-svg';
import {StyleSheet} from 'react-native-unistyles';

import {Text} from '../primitives';
import {logoFrom, type Logo} from './logoKind';

export {drawableSvg} from './logoKind';

export interface AppLogoProps {
  name: string;
  /** https URL of the logo (SVG or a picture); a letter tile without one. */
  uri?: string;
  size?: number;
}

/** Logos already fetched this session; `null` is one that cannot be drawn. */
const cache = new Map<string, Logo | null>();
const pending = new Map<string, Promise<Logo | null>>();
const LAZY_MS = 120;

function load(uri: string): Promise<Logo | null> {
  let job = pending.get(uri);
  if (!job) {
    job = fetch(uri)
      .then(async answer => {
        if (!answer.ok) {
          return null;
        }
        const type = answer.headers.get('content-type') ?? '';
        if (/^image\/(?!svg)/i.test(type)) {
          return {picture: true} as const;
        }
        return logoFrom(type, await answer.text());
      })
      .catch(() => null)
      .then(logo => {
        cache.set(uri, logo);
        pending.delete(uri);
        return logo;
      });
    pending.set(uri, job);
  }
  return job;
}

/**
 * A logo the SVG renderer cannot draw (bad path data throws while the
 * elements render, after `SvgXml`'s own parse check) falls back to the
 * letter tile instead of taking the screen down.
 */
class LogoBoundary extends React.Component<
  {onError: () => void; children: React.ReactNode},
  {broken: boolean}
> {
  state = {broken: false};

  static getDerivedStateFromError() {
    return {broken: true};
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.broken ? null : this.props.children;
  }
}

/**
 * An app's logo on a rounded tile. Until the logo is there, and whenever it
 * cannot be loaded or drawn, the tile shows the app's first letter.
 */
export function AppLogo({name, uri, size = 40}: AppLogoProps) {
  const [logo, setLogo] = useState<Logo | null>(
    uri ? (cache.get(uri) ?? null) : null,
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!uri) {
      setLogo(null);
      return;
    }
    const known = cache.get(uri);
    if (known !== undefined) {
      setLogo(known);
      return;
    }
    let current = true;
    // Rows flung past within a moment never fetch: the directory has
    // ~1,700 apps and only the ones that stay on screen need a logo.
    const timer = setTimeout(() => {
      load(uri).then(loaded => {
        if (current) {
          setLogo(loaded);
        }
      });
    }, LAZY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [uri]);
  const inner = Math.round(size * 0.6);
  return (
    <View style={styles.tile(size)} accessibilityElementsHidden>
      {logo && uri && !failed ? (
        'svg' in logo ? (
          <LogoBoundary onError={() => setFailed(true)}>
            <SvgXml
              xml={logo.svg}
              width={inner}
              height={inner}
              onError={() => setFailed(true)}
            />
          </LogoBoundary>
        ) : (
          <Image
            source={{uri}}
            style={{width: inner, height: inner}}
            resizeMode="contain"
            onError={() => setFailed(true)}
          />
        )
      ) : (
        <Text variant="headline" style={styles.letter}>
          {name.trim().charAt(0).toUpperCase() || '?'}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create(theme => ({
  letter: {
    color: theme.dark ? '#5D5D66' : theme.colors.textSecondary,
  },
  tile: (size: number) => ({
    width: size,
    height: size,
    borderRadius: Math.round(size * 0.28),
    alignItems: 'center',
    justifyContent: 'center',
    // Logos are drawn for a light ground; in the dark theme the tile stays light.
    backgroundColor: theme.dark ? '#F4F4F5' : theme.colors.surface,
    borderWidth: theme.sizes.hairline,
    borderColor: theme.colors.border,
    overflow: 'hidden',
  }),
}));
