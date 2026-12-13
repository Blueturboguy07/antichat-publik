// publik edition: publik's cloud models as an option next to the models on
// this phone. Privacy stays the default: nothing changes until the person
// picks a cloud model, and a private (offline) chat always answers on the
// phone.
//
// While a cloud model is chosen, upstream's chat pipeline sees it as its
// remote model (ModelStore.remoteModels, activeRemoteBinding, the request
// seam's remote defaults) and `modelStore.engine` is a PublikEngine. AntiChat's
// model engine keeps the phone's model loaded as before; its context is kept
// aside here (not in modelStore) so the remote pipeline is used, and it is put
// back when the person picks a model on this phone again. When the model
// engine loads another context meanwhile, the reaction below keeps it aside
// too, so the two never fight over modelStore.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {makeAutoObservable, reaction, runInAction} from 'mobx';

import {OpenAICompletionEngine} from '../api/completionEngines';
import {chatSessionStore, modelStore, serverStore} from '../store';
import type {CompletionEngine} from '../utils/completionTypes';
import {DEFAULT_BASE_URL, MODELS, isSafePublikLink} from './publik';
import {PublikEngine, type LocalReason} from './engine';

export interface CloudModel {
  /** The name publik is sent: a tier or a `vendor/model` name. */
  id: string;
  name: string;
  /** One line under the name. */
  description: string;
  tier: boolean;
}

const SELECTED_KEY = 'publik.cloudModel';
const MODELS_KEY = 'publik.cloudModels';
const SERVER_NAME = 'publik';

const TIER_NAMES: Record<string, string> = {
  [MODELS.fast]: 'publik Fast',
  [MODELS.balanced]: 'publik Balanced',
  [MODELS.smart]: 'publik Smart',
};
const TIER_LINES: Record<string, string> = {
  [MODELS.fast]: 'Quick answers, picked by publik',
  [MODELS.balanced]: 'Good for most things, picked by publik',
  [MODELS.smart]: 'publik’s strongest model for hard questions',
};
const VENDORS: Record<string, string> = {
  anthropic: 'Anthropic',
  google: 'Google',
  openai: 'OpenAI',
};

/** The three tiers, shown before publik's list has been read. */
export const DEFAULT_CLOUD_MODELS: CloudModel[] = [
  MODELS.fast,
  MODELS.balanced,
  MODELS.smart,
].map(id => ({
  id,
  name: TIER_NAMES[id],
  description: TIER_LINES[id],
  tier: true,
}));

/** "anthropic/claude-sonnet-4-6" → "Claude Sonnet 4.6". */
export function prettyModelName(id: string): string {
  const bare = id.slice(id.indexOf('/') + 1);
  const words: string[] = [];
  for (const part of bare.split('-').filter(Boolean)) {
    const last = words[words.length - 1];
    if (/^\d+(\.\d+)?$/.test(part) && last && /^\d+(\.\d+)?$/.test(last)) {
      words[words.length - 1] = `${last}.${part}`;
    } else {
      words.push(part);
    }
  }
  return words
    .map(word =>
      /^\d/.test(word) ? word : word[0].toUpperCase() + word.slice(1),
    )
    .join(' ');
}

/**
 * GET /models → what an app user may pick: the three tiers, then every
 * vendor model that is `available` and not `fellows_only`. Bare names (aliases
 * of the tiers) are never listed.
 */
export function parseCloudModels(body: unknown): CloudModel[] {
  const rows = (body as {data?: unknown} | null)?.data;
  if (!Array.isArray(rows)) {
    return DEFAULT_CLOUD_MODELS;
  }
  const ids = new Set(rows.map(row => (row as {id?: unknown})?.id));
  const tiers = DEFAULT_CLOUD_MODELS.filter(model => ids.has(model.id));
  const vendors: CloudModel[] = [];
  for (const raw of rows) {
    const row = raw as {
      id?: unknown;
      kind?: unknown;
      available?: unknown;
      fellows_only?: unknown;
      owned_by?: unknown;
    };
    if (
      typeof row?.id !== 'string' ||
      !row.id.includes('/') ||
      row.kind !== 'pinned' ||
      row.available !== true ||
      row.fellows_only === true
    ) {
      continue;
    }
    const vendor = row.id.split('/')[0];
    vendors.push({
      id: row.id,
      name: prettyModelName(row.id),
      description: `By ${VENDORS[vendor] ?? (typeof row.owned_by === 'string' ? row.owned_by : vendor)}`,
      tier: false,
    });
  }
  return [...(tiers.length ? tiers : DEFAULT_CLOUD_MODELS), ...vendors];
}

/** What was kept aside of the phone's model while a cloud model answers. */
interface LocalStash {
  context: NonNullable<typeof modelStore.context>;
  engine: CompletionEngine | undefined;
  activeModelId: string | undefined;
  activeContextSettings: typeof modelStore.activeContextSettings;
  isMultimodalActive: boolean;
}

export interface CloudHooks {
  /** The phone's model is loaded and in use by AntiChat's model engine. */
  localLoaded: () => boolean;
  online: () => boolean;
  onOfflineFallback: () => void;
}

/**
 * The window AntiChat plans for with a publik cloud model: every model publik
 * offers takes at least 128k tokens, so long chats keep their history instead
 * of being summarised at a phone model's size.
 */
export const CLOUD_CONTEXT = 128_000;

export class PublikCloud {
  key: string | null = null;
  models: CloudModel[] = DEFAULT_CLOUD_MODELS;
  selectedId: string | null = null;
  smartLocked = false;
  handle: string | null = null;
  usedPercent: number | null = null;

  private hooks: CloudHooks | null = null;
  private stash: LocalStash | null = null;
  private engine: PublikEngine | null = null;
  private applying = false;
  private stopWatching: (() => void) | null = null;
  private topUpUrl: string | null = null;

  constructor() {
    makeAutoObservable<
      PublikCloud,
      'hooks' | 'stash' | 'engine' | 'applying' | 'stopWatching' | 'topUpUrl'
    >(this, {
      hooks: false,
      stash: false,
      engine: false,
      applying: false,
      stopWatching: false,
      topUpUrl: false,
    });
  }

  /** The current chat is a private (offline) chat, or one is being started. */
  get isPrivate(): boolean {
    const {offlineChats} =
      require('../antichat/engine/offline') as typeof import('../antichat/engine/offline');
    return (
      offlineChats.armed || offlineChats.has(chatSessionStore.activeSessionId)
    );
  }

  get selected(): CloudModel | null {
    return (
      this.models.find(model => model.id === this.selectedId) ??
      (this.selectedId
        ? {
            id: this.selectedId,
            name:
              TIER_NAMES[this.selectedId] ?? prettyModelName(this.selectedId),
            description: '',
            tier: this.selectedId in TIER_NAMES,
          }
        : null)
    );
  }

  /** A cloud model answers the current chat. */
  get active(): boolean {
    return this.selectedId !== null && !this.isPrivate;
  }

  isLocked(id: string): boolean {
    return id === MODELS.smart && this.smartLocked;
  }

  /** After the gate: restore the choice and read the list. */
  async start(key: string, hooks: CloudHooks): Promise<void> {
    runInAction(() => {
      this.key = key;
    });
    this.hooks = hooks;
    this.stopWatching ??= reaction(
      () => [modelStore.context, modelStore.engine] as const,
      () => this.keepOverlay(),
    );
    const [selected, cached] = await Promise.all([
      AsyncStorage.getItem(SELECTED_KEY).catch(() => null),
      AsyncStorage.getItem(MODELS_KEY).catch(() => null),
    ]);
    if (cached) {
      try {
        const models = parseCloudModels(JSON.parse(cached));
        runInAction(() => {
          this.models = models;
        });
      } catch {
        // A bad cache: the tiers until the next read.
      }
    }
    if (selected) {
      this.select(selected, {save: false});
    }
    this.refresh().catch(() => undefined);
  }

  /** Sign out: back to the phone's model, forget the choice and the key. */
  async stop(): Promise<void> {
    this.deselect();
    this.stopWatching?.();
    this.stopWatching = null;
    const server = serverStore.servers.find(s => s.url === DEFAULT_BASE_URL);
    if (server) {
      serverStore.removeServer(server.id);
    }
    await Promise.all(
      [SELECTED_KEY, MODELS_KEY].map(key =>
        AsyncStorage.removeItem(key).catch(() => undefined),
      ),
    );
    runInAction(() => {
      this.key = null;
      this.handle = null;
      this.usedPercent = null;
      this.models = DEFAULT_CLOUD_MODELS;
    });
  }

  /** GET /models and GET /wallet with this phone's key. */
  async refresh(): Promise<void> {
    const key = this.key;
    if (!key) {
      return;
    }
    const headers = {authorization: `Bearer ${key}`};
    const [models, wallet] = await Promise.all([
      fetchJson(`${DEFAULT_BASE_URL}/models`, headers),
      fetchJson(`${DEFAULT_BASE_URL}/wallet`, headers),
    ]);
    if (models) {
      const list = parseCloudModels(models);
      AsyncStorage.setItem(MODELS_KEY, JSON.stringify(models)).catch(
        () => undefined,
      );
      runInAction(() => {
        this.models = list;
      });
    }
    if (wallet) {
      this.readWallet(wallet);
    }
  }

  readWallet(wallet: Record<string, any>): void {
    this.topUpUrl = isSafePublikLink(wallet.top_up_url)
      ? wallet.top_up_url
      : null;
    runInAction(() => {
      this.smartLocked = wallet.smart_locked === true;
      this.handle =
        typeof wallet.account?.handle === 'string' && wallet.account.handle
          ? wallet.account.handle
          : null;
      this.usedPercent =
        typeof wallet.used_percent === 'number' ? wallet.used_percent : null;
    });
  }

  /** Answer with this cloud model from now on (private chats excepted). */
  select(id: string, options: {save?: boolean} = {}): void {
    if (!this.key || this.isLocked(id)) {
      return;
    }
    if (options.save !== false) {
      AsyncStorage.setItem(SELECTED_KEY, id).catch(() => undefined);
    }
    runInAction(() => {
      this.selectedId = id;
    });
    this.engine = this.makeEngine(id);
    this.apply();
  }

  /** Back to the phone's model, exactly as before. */
  deselect(): void {
    if (this.selectedId === null) {
      return;
    }
    AsyncStorage.removeItem(SELECTED_KEY).catch(() => undefined);
    runInAction(() => {
      this.selectedId = null;
    });
    const stash = this.stash;
    this.stash = null;
    this.engine = null;
    this.applying = true;
    try {
      runInAction(() => {
        modelStore.activeRemoteBinding = undefined;
        // The cloud model must not stay the active model: the next message
        // would go to publik through a plain engine with no key, although
        // the user chose the phone.
        const server = serverStore.servers.find(
          s => s.url === DEFAULT_BASE_URL,
        );
        if (server) {
          serverStore.userSelectedModels
            .filter(model => model.serverId === server.id)
            .forEach(model =>
              serverStore.removeUserSelectedModel(
                server.id,
                model.remoteModelId,
              ),
            );
          if (modelStore.activeModelId?.startsWith(`${server.id}/`)) {
            modelStore.activeModelId = stash?.activeModelId;
          }
        }
        if (stash && this.hooks?.localLoaded()) {
          modelStore.context = stash.context;
          modelStore.engine = stash.engine;
          modelStore.activeContextSettings = stash.activeContextSettings;
          modelStore.isMultimodalActive = stash.isMultimodalActive;
          if (stash.activeModelId) {
            modelStore.setActiveModel(stash.activeModelId);
          }
        } else {
          // The phone's model was unloaded meanwhile: AntiChat loads it again.
          modelStore.engine = undefined;
        }
      });
    } finally {
      this.applying = false;
    }
  }

  private serverId(): string {
    const existing = serverStore.servers.find(s => s.url === DEFAULT_BASE_URL);
    if (existing) {
      if (existing.contextLength !== CLOUD_CONTEXT) {
        serverStore.updateServer(existing.id, {contextLength: CLOUD_CONTEXT});
      }
      return existing.id;
    }
    return serverStore.addServer({
      name: SERVER_NAME,
      url: DEFAULT_BASE_URL,
      serverType: 'OpenAI',
      contextLength: CLOUD_CONTEXT,
    });
  }

  private makeEngine(id: string): PublikEngine {
    const key = this.key ?? '';
    return new PublikEngine({
      remote: new OpenAICompletionEngine({
        url: DEFAULT_BASE_URL,
        remoteModelId: id,
        apiKey: key,
        serverType: 'OpenAI',
      }),
      local: () =>
        this.stash && this.hooks?.localLoaded()
          ? (this.stash.engine ?? null)
          : null,
      localReason: (): LocalReason =>
        this.isPrivate
          ? 'private'
          : this.hooks?.online() === false
            ? 'offline'
            : null,
      onOfflineFallback: () => this.hooks?.onOfflineFallback(),
      topUpUrl: async () => {
        await this.refresh().catch(() => undefined);
        return this.topUpUrl;
      },
    });
  }

  /** Put the cloud model in modelStore; the phone's context goes aside. */
  private apply(): void {
    const id = this.selectedId;
    const engine = this.engine;
    if (!id || !engine) {
      return;
    }
    const serverId = this.serverId();
    serverStore.addUserSelectedModel(serverId, id);
    const modelId = `${serverId}/${id}`;
    this.applying = true;
    try {
      runInAction(() => {
        if (modelStore.context) {
          this.stash = {
            context: modelStore.context,
            engine: modelStore.engine,
            activeModelId: modelStore.activeModelId,
            activeContextSettings: modelStore.activeContextSettings,
            isMultimodalActive: modelStore.isMultimodalActive,
          };
        }
        modelStore.context = undefined;
        modelStore.activeContextSettings = undefined;
        modelStore.isMultimodalActive = false;
        modelStore.engine = engine;
        modelStore.activeRemoteBinding = {
          modelId,
          serverId,
          remoteModelId: id,
          url: DEFAULT_BASE_URL,
          serverType: 'OpenAI',
        };
        modelStore.setActiveModel(modelId);
      });
    } finally {
      this.applying = false;
    }
  }

  /** AntiChat's model engine (re)loaded or released a model: keep the cloud model in front. */
  private keepOverlay(): void {
    if (this.applying || !this.selectedId) {
      return;
    }
    if (modelStore.context || modelStore.engine !== this.engine) {
      this.apply();
    }
  }
}

async function fetchJson(
  url: string,
  headers: Record<string, string>,
): Promise<Record<string, any> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {headers, signal: controller.signal});
    if (!res.ok) {
      return null;
    }
    const body = await res.json().catch(() => null);
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const publikCloud = new PublikCloud();
