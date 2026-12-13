// Resolved by metro.config.js (test builds: index.ts, all others: stub.ts)
// and by jest.config.js (stub.ts).
declare module 'antichat-fake-connectors' {
  import type {FetchLike} from '../../engine/mcp/client';
  export const FAKE_RELAY_BASE: string;
  export const fakeConnectorsAvailable: boolean;
  export function fakeConnectorsFetch(real: FetchLike): FetchLike;
  export function resetFakeConnectors(): void;
}
