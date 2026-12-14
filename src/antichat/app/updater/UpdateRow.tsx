/** Settings → About on Android: update status, and a way to check now. */
import React from 'react';
import {observer} from 'mobx-react';

import {Row} from '../../ui/settings/components';
import {updater} from './store';

export const UpdateRow = observer(function UpdateRowView() {
  const store = updater();
  if (!store.supported) {
    return null;
  }
  const value = store.checking
    ? 'Checking…'
    : store.available
      ? `${store.available.version} available`
      : store.checkFailed
        ? 'Could not check'
        : store.checkedAt
          ? 'Up to date'
          : 'Check now';
  return (
    <Row
      testID="about-updates"
      title="Updates"
      value={value}
      chevron={!!store.available}
      disabled={store.checking}
      onPress={() => {
        if (store.available) {
          store.show();
        } else {
          store.check({manual: true}).catch(() => {});
        }
      }}
    />
  );
});
