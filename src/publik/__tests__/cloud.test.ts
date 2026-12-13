import '../../antichat/testing/setup';
import {runInAction} from 'mobx';

jest.mock('../../store', () => {
  const {observable: obs} = require('mobx');
  const modelStore = obs({
    context: undefined as any,
    engine: undefined as any,
    activeModelId: undefined as string | undefined,
    activeRemoteBinding: undefined as any,
    activeContextSettings: undefined as any,
    isMultimodalActive: false,
    setActiveModel(id: string) {
      this.activeModelId = id;
    },
  });
  const servers: any[] = [];
  const serverStore = {
    servers,
    userSelectedModels: [] as any[],
    addServer(config: any) {
      const id = `server-${servers.length + 1}`;
      servers.push({...config, id});
      return id;
    },
    addUserSelectedModel(serverId: string, remoteModelId: string) {
      this.userSelectedModels.push({serverId, remoteModelId});
    },
    removeUserSelectedModel(serverId: string, remoteModelId: string) {
      this.userSelectedModels = this.userSelectedModels.filter(
        (m: any) =>
          !(m.serverId === serverId && m.remoteModelId === remoteModelId),
      );
    },
    updateServer(id: string, updates: any) {
      Object.assign(servers.find(s => s.id === id) ?? {}, updates);
      return true;
    },
    removeServer(id: string) {
      servers.splice(
        servers.findIndex(s => s.id === id),
        1,
      );
    },
  };
  const chatSessionStore = obs({activeSessionId: 'chat-1' as string | null});
  return {modelStore, serverStore, chatSessionStore};
});
jest.mock('../../api/completionEngines', () => ({
  OpenAICompletionEngine: jest.fn().mockImplementation((endpoint: any) => ({
    endpoint,
    completion: jest.fn(),
    stopCompletion: jest.fn(),
  })),
}));
jest.mock('../../antichat/engine/offline', () => {
  const {observable: obs} = require('mobx');
  const state = obs({armed: false, ids: new Set<string>()});
  return {
    offlineChats: {
      get armed() {
        return state.armed;
      },
      has: (id?: string | null) => !!id && state.ids.has(id),
      state,
    },
  };
});

import {modelStore, serverStore} from '../../store';
import {
  DEFAULT_CLOUD_MODELS,
  PublikCloud,
  parseCloudModels,
  prettyModelName,
} from '../cloud';
import {PublikEngine} from '../engine';

const offline = (require('../../antichat/engine/offline') as any).offlineChats
  .state;

const MODELS_BODY = {
  object: 'list',
  data: [
    {id: 'publik-fast', kind: 'tier'},
    {id: 'publik-balanced', kind: 'tier'},
    {id: 'publik-default', kind: 'tier'},
    {id: 'publik-smart', kind: 'tier'},
    {id: 'gpt-4o', kind: 'compat_openai'},
    {id: 'claude-sonnet-4-6', kind: 'compat_anthropic'},
    {
      id: 'anthropic/claude-sonnet-4-6',
      kind: 'pinned',
      available: true,
      owned_by: 'anthropic',
    },
    {id: 'anthropic/claude-opus-5-5', kind: 'pinned', available: false},
    {id: 'google/gemini-3.8-flash', kind: 'pinned', available: true},
    {
      id: 'zai-org/GLM-5.3',
      kind: 'pinned',
      available: true,
      fellows_only: true,
    },
  ],
};

describe('parseCloudModels', () => {
  it('lists the three tiers, then available vendor models only', () => {
    const models = parseCloudModels(MODELS_BODY);
    expect(models.map(m => m.id)).toEqual([
      'publik-fast',
      'publik-balanced',
      'publik-smart',
      'anthropic/claude-sonnet-4-6',
      'google/gemini-3.8-flash',
    ]);
    expect(models[0].name).toBe('publik Fast');
    expect(models[3]).toMatchObject({
      name: 'Claude Sonnet 4.6',
      description: 'By Anthropic',
    });
  });

  it('falls back to the tiers on a body it cannot read', () => {
    expect(parseCloudModels(null)).toBe(DEFAULT_CLOUD_MODELS);
    expect(parseCloudModels({data: 'x'})).toBe(DEFAULT_CLOUD_MODELS);
  });

  it('names vendor models for people', () => {
    expect(prettyModelName('google/gemini-3.8-flash')).toBe('Gemini 3.8 Flash');
    expect(prettyModelName('anthropic/claude-opus-4-6')).toBe(
      'Claude Opus 4.6',
    );
    expect(prettyModelName('google/gemini-4-argon')).toBe('Gemini 4 Argon');
  });
});

describe('PublikCloud', () => {
  // Class instances, as in the app: MobX keeps them by reference.
  class FakeEngine {
    completion = jest.fn();
    stopCompletion = jest.fn();
  }
  class FakeContext {
    constructor(readonly id: number) {}
  }
  const localEngine = new FakeEngine();
  const localContext = new FakeContext(7);
  let loaded = true;

  let clouds: PublikCloud[] = [];
  afterEach(async () => {
    await Promise.all(clouds.map(cloud => cloud.stop()));
    clouds = [];
  });

  const make = async () => {
    const cloud = new PublikCloud();
    clouds.push(cloud);
    (global as any).fetch = jest.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.endsWith('/models')
          ? MODELS_BODY
          : {
              smart_locked: false,
              account: {handle: 'ana'},
              used_percent: 12.5,
              top_up_url: 'https://publikhq.com/wallet/add',
            },
    }));
    await cloud.start('pk_test', {
      localLoaded: () => loaded,
      online: () => true,
      onOfflineFallback: jest.fn(),
    });
    await new Promise(r => setTimeout(r, 0));
    return cloud;
  };

  beforeEach(() => {
    loaded = true;
    offline.armed = false;
    offline.ids.clear();
    runInAction(() => {
      modelStore.context = localContext as any;
      modelStore.engine = localEngine as any;
      modelStore.activeModelId = 'local-smart';
      modelStore.activeRemoteBinding = undefined;
    });
  });

  it('reads the account and the list', async () => {
    const cloud = await make();
    expect(cloud.handle).toBe('ana');
    expect(cloud.usedPercent).toBe(12.5);
    expect(cloud.models).toHaveLength(5);
  });

  it('puts the cloud model in front and gives the phone model back', async () => {
    const cloud = await make();
    cloud.select('publik-fast');
    expect(modelStore.engine).toBeInstanceOf(PublikEngine);
    expect(modelStore.context).toBeUndefined();
    const serverId = serverStore.servers[0].id;
    // A cloud model plans with a big window, not a phone model's.
    expect(serverStore.servers[0].contextLength).toBe(128_000);
    expect(modelStore.activeModelId).toBe(`${serverId}/publik-fast`);
    expect(modelStore.activeRemoteBinding).toMatchObject({
      remoteModelId: 'publik-fast',
      serverType: 'OpenAI',
    });
    expect(cloud.active).toBe(true);

    cloud.deselect();
    expect(modelStore.engine).toBe(localEngine);
    expect(modelStore.context).toBe(localContext);
    expect(modelStore.activeModelId).toBe('local-smart');
    expect(modelStore.activeRemoteBinding).toBeUndefined();
  });

  it('leaves no cloud model active when the phone has none to give back', async () => {
    runInAction(() => {
      modelStore.context = undefined;
      modelStore.engine = undefined;
      modelStore.activeModelId = undefined;
    });
    const cloud = await make();
    cloud.select('publik-fast');
    cloud.deselect();
    // The next message must not go to publik through a keyless engine.
    expect(modelStore.activeModelId).toBeUndefined();
    expect(
      serverStore.userSelectedModels.some(
        (m: any) => m.serverId === serverStore.servers[0].id,
      ),
    ).toBe(false);
  });

  it('keeps the cloud model when the phone loads another model', async () => {
    const cloud = await make();
    cloud.select('publik-balanced');
    const newer = new FakeContext(8);
    const newerEngine = new FakeEngine();
    runInAction(() => {
      modelStore.context = newer as any;
      modelStore.engine = newerEngine as any;
      modelStore.activeModelId = 'local-fast';
    });
    expect(modelStore.engine).toBeInstanceOf(PublikEngine);
    expect(modelStore.context).toBeUndefined();
    cloud.deselect();
    expect(modelStore.context).toBe(newer);
    expect(modelStore.engine).toBe(newerEngine);
    expect(modelStore.activeModelId).toBe('local-fast');
  });

  it('does not hand back a model the phone unloaded', async () => {
    const cloud = await make();
    cloud.select('publik-fast');
    loaded = false;
    cloud.deselect();
    expect(modelStore.engine).toBeUndefined();
  });

  it('is not active in a private chat', async () => {
    const cloud = await make();
    cloud.select('publik-fast');
    offline.ids.add('chat-1');
    expect(cloud.isPrivate).toBe(true);
    expect(cloud.active).toBe(false);
    offline.ids.clear();
    offline.armed = true;
    expect(cloud.active).toBe(false);
  });

  it('refuses publik Smart while it is locked', async () => {
    const cloud = await make();
    cloud.readWallet({smart_locked: true});
    cloud.select('publik-smart');
    expect(cloud.selectedId).not.toBe('publik-smart');
  });

  it('forgets everything at sign-out', async () => {
    const cloud = await make();
    cloud.select('publik-fast');
    await cloud.stop();
    expect(cloud.key).toBeNull();
    expect(cloud.selectedId).toBeNull();
    expect(serverStore.servers).toHaveLength(0);
    expect(modelStore.engine).toBe(localEngine);
  });
});
