/**
 * Work that should outlive a trip to another app, such as a network request
 * in flight. On iOS the app asks UIKit for extra running time (about 30 s)
 * while `work` runs; elsewhere it simply runs (Android keeps a backgrounded
 * app's JS and network going).
 *
 * Never for the model on this phone: iOS forbids GPU work in the background.
 */
import {Platform} from 'react-native';

import {antichatNative} from '../engine/downloads/native';

export async function keepRunningInBackground<T>(
  name: string,
  work: () => Promise<T>,
): Promise<T> {
  const native = antichatNative;
  if (Platform.OS !== 'ios' || !native?.beginBackgroundWork) {
    return work();
  }
  const id = await native.beginBackgroundWork(name).catch(() => null);
  try {
    return await work();
  } finally {
    if (id !== null) {
      native.endBackgroundWork?.(id).catch(() => undefined);
    }
  }
}
