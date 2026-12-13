/**
 * What every non-test build bundles in place of the fake connectors (see
 * index.ts and metro.config.js): nothing.
 */
import type {FetchLike} from '../../engine/mcp/client';

export const FAKE_RELAY_BASE = '';
export const fakeConnectorsAvailable = false;
export function fakeConnectorsFetch(real: FetchLike): FetchLike {
  return real;
}
export function resetFakeConnectors(): void {}
