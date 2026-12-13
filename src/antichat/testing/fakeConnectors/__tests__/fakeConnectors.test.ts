/**
 * The fake connectors run the whole chain the app runs against the real
 * relay: connect → connected → Composio search → execute → result. And they
 * stay out of every build that is not a fake-connectors test build.
 */
import {ConnectorsStore} from '../../../engine/mcp/store';
import {RelayClient} from '../../../engine/mcp/relay';
import {registerConnectorTools} from '../../../engine/mcp/tools';
import {ToolCatalog} from '../../../engine/tools/catalog';
import {memoryStorage} from '../../../engine/mcp/__tests__/support';
import {FAKE_RELAY_BASE, fakeConnectorsFetch, resetFakeConnectors} from '..';

jest.useRealTimers();

function fakeStore() {
  const doFetch = fakeConnectorsFetch(async () => {
    throw new Error('no network in this test');
  });
  const storage = memoryStorage();
  return new ConnectorsStore({
    relay: new RelayClient({
      baseUrl: FAKE_RELAY_BASE,
      fetch: doFetch,
      installId: async () => '11111111-2222-4333-8444-555555555555',
    }),
    storage,
    secure: storage,
    fetch: doFetch,
    randomBytes: length => new Uint8Array(length).fill(7),
    openUrl: async () => {},
    openSheet: async () => 'returned',
    openAuth: async () => 'antichat://oauth/callback',
    isOnline: () => true,
    pollIntervalMs: 1,
    pollTimeoutMs: 5000,
  });
}

describe('fake connectors', () => {
  beforeEach(resetFakeConnectors);

  it('connects Gmail and runs a mail search through the Composio tools', async () => {
    const store = fakeStore();
    await store.refresh();
    expect(store.toolkits.map(toolkit => toolkit.slug)).toEqual(
      expect.arrayContaining(['gmail', 'github', 'miro', 'outlook']),
    );
    expect(await store.connect('gmail')).toBe(true);
    expect(store.isConnected('gmail')).toBe(true);

    const catalog = new ToolCatalog();
    const stop = registerConnectorTools(store, catalog);
    const search = catalog.get('COMPOSIO_SEARCH_TOOLS')!;
    const execute = catalog.get('COMPOSIO_MULTI_EXECUTE_TOOL')!;
    expect(search && execute).toBeTruthy();

    // A Dutch request finds the Gmail action, as Composio's search does.
    const found = await search.execute(
      {query: 'kijk in mijn mail of er iets nieuws is'},
      {now: new Date(), turnId: 'chat-1:t:0'},
    );
    expect(found.text).toContain('GMAIL_FETCH_EMAILS');

    const result = await execute.execute(
      {
        tools: [
          {tool_slug: 'GMAIL_FETCH_EMAILS', arguments: {query: 'is:unread'}},
        ],
      },
      {now: new Date(), turnId: 'chat-1:t:0'},
    );
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain('Zondag eten?');
    stop();
  }, 20000);

  it('refuses actions of an app that is not connected', async () => {
    const store = fakeStore();
    await store.refresh();
    const catalog = new ToolCatalog();
    const stop = registerConnectorTools(store, catalog);
    // Composio tools exist only once something is connected.
    expect(catalog.has('COMPOSIO_MULTI_EXECUTE_TOOL')).toBe(false);
    stop();
  }, 20000);
});

describe('fake connectors stay out of other builds', () => {
  const resolve = (relayUrl: string | undefined) => {
    const saved = process.env.ANTICHAT_RELAY_URL;
    if (relayUrl === undefined) {
      delete process.env.ANTICHAT_RELAY_URL;
    } else {
      process.env.ANTICHAT_RELAY_URL = relayUrl;
    }
    try {
      jest.isolateModules(() => {});
      const config = require('../../../../../metro.config.js');
      return config.resolver.resolveRequest(
        {resolveRequest: () => ({type: 'empty'})},
        'antichat-fake-connectors',
        'android',
      ).filePath as string;
    } finally {
      if (saved === undefined) {
        delete process.env.ANTICHAT_RELAY_URL;
      } else {
        process.env.ANTICHAT_RELAY_URL = saved;
      }
    }
  };

  it('bundles the stub unless the build asks for the fake', () => {
    expect(resolve(undefined)).toMatch(/fakeConnectors\/stub\.ts$/);
    expect(resolve('https://relay.example')).toMatch(/stub\.ts$/);
    expect(resolve('fake://connectors')).toMatch(/fakeConnectors\/index\.ts$/);
  });

  it('the stub does nothing', () => {
    const stub = require('../stub');
    const real = jest.fn();
    expect(stub.fakeConnectorsAvailable).toBe(false);
    expect(stub.fakeConnectorsFetch(real)).toBe(real);
  });
});
