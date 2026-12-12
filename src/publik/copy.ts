// publik edition: the few lines of AntiChat's copy that are not true here (it
// signs in with publik and can answer with publik's cloud models). The English
// catalog is registered again with these lines replaced; every other string is
// AntiChat's own. PublikGate applies it once, when the app starts.
import {registerLocale} from '../antichat/locales';
import shell from '../antichat/locales/en.json';
import m6 from '../antichat/locales/en.m6.json';

export const PUBLIK_COPY = {
  footnote:
    'Free to start: on publik cloud right away, or on this phone with one download of about {{size}}.',
  footnoteUnknown:
    'Free to start: on publik cloud right away, or on this phone with one download.',
  stays1:
    'Everything you type and every answer, unless you pick a publik cloud model',
  never1: 'No chats sent to publik, unless you pick a cloud model',
  footer:
    'Signed in with publik, which counts when the app is opened. In airplane mode AntiChat keeps working on this phone. That is the simplest way to check.',
};

export function applyPublikCopy(): void {
  registerLocale('en', {
    ...shell,
    ...m6,
    firstRun: {
      ...m6.firstRun,
      footnote: PUBLIK_COPY.footnote,
      footnoteUnknown: PUBLIK_COPY.footnoteUnknown,
    },
    settings: {
      ...m6.settings,
      privacy_: {
        ...m6.settings.privacy_,
        stays1: PUBLIK_COPY.stays1,
        never1: PUBLIK_COPY.never1,
        footer: PUBLIK_COPY.footer,
      },
    },
  });
}
