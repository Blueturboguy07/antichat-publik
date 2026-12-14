// publik edition: the completion engine that stands in modelStore.engine while
// a publik cloud model is chosen. Each request goes to publik, except
//  - in a private (offline) chat: always the model on this phone, silently;
//  - with no connection: the model on this phone, with a short note.
// Errors from publik come back tagged (`publikErrorText`) so the chat can show
// publik's own message and its one link.
//
// A cloud answer keeps going when the person switches apps: on iOS the app asks
// for extra running time while the request is in flight. When iOS suspends it
// anyway before anything was shown, the request is sent again once the app is
// back, instead of an error. (The model on this phone stays foreground-only.)
import {AppState} from 'react-native';

import {keepRunningInBackground} from '../antichat/adapters/backgroundWork';
import {RemoteHttpError} from '../utils/errors';
import type {
  ApiCompletionParams,
  CompletionEngine,
  CompletionResult,
  CompletionStreamData,
} from '../utils/completionTypes';

/** Why a request stays on the phone, or null: it goes to publik. */
export type LocalReason = 'private' | 'offline' | null;

export interface PublikEngineDeps {
  remote: CompletionEngine;
  /** The engine of the model on this phone, when one is loaded. */
  local: () => CompletionEngine | null;
  localReason: () => LocalReason;
  /** The answer comes from the phone because there is no connection. */
  onOfflineFallback?: () => void;
  /** GET /wallet's top_up_url, read when publik answers 402. */
  topUpUrl?: () => Promise<string | null>;
  /** App lifecycle; the default reads React Native's AppState. */
  lifecycle?: Lifecycle;
}

/** What the engine needs to know about the app leaving the screen. */
export interface Lifecycle {
  /** Watch from now on; `away()` says whether the app left the screen since. */
  watch(): {away(): boolean; stop(): void};
  /** Resolves once the app is on screen. */
  untilForeground(): Promise<void>;
  /** Runs `work` with extra running time after the app leaves the screen. */
  keepRunning<T>(work: () => Promise<T>): Promise<T>;
}

export const appLifecycle: Lifecycle = {
  watch() {
    let away = AppState.currentState === 'background';
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') {
        away = true;
      }
    });
    return {away: () => away, stop: () => subscription.remove()};
  },
  untilForeground() {
    if (AppState.currentState === 'active') {
      return Promise.resolve();
    }
    return new Promise(resolve => {
      const subscription = AppState.addEventListener('change', state => {
        if (state === 'active') {
          subscription.remove();
          resolve();
        }
      });
    });
  },
  keepRunning: work => keepRunningInBackground('publik-cloud-answer', work),
};

const OFFLINE_NO_LOCAL =
  'You’re offline, and publik’s cloud models need a connection. Pick a model on this phone in Manage models.';
export const PUBLIK_ERROR_PREFIX = '[publik ';

/**
 * The text the chat stores for a publik error: `[publik 402 <url>] message`.
 * The url (a publik link) is optional.
 */
export function publikErrorText(
  status: number,
  message: string,
  url?: string | null,
): string {
  // Only a publik link is ever shown.
  const link = url && /^https:\/\/publikhq\.com\/\S*$/.test(url) ? url : null;
  return `${PUBLIK_ERROR_PREFIX}${status}${link ? ` ${link}` : ''}] ${message}`;
}

export interface PublikErrorInfo {
  status: number;
  message: string;
  url: string | null;
}

/** Reads a stored row's text back; null for every other error. */
export function parsePublikError(
  text: string | null | undefined,
): PublikErrorInfo | null {
  if (!text) {
    return null;
  }
  const match =
    /\[publik (\d{1,3})(?: (https:\/\/publikhq\.com\/\S*))?\] (.+)$/s.exec(
      text,
    );
  if (!match) {
    return null;
  }
  return {status: Number(match[1]), url: match[2] ?? null, message: match[3]};
}

const PHONE_IDENTITY = "runs entirely on the user's phone";
const CLOUD_IDENTITY =
  "answers through a cloud model on publik in this chat, not on the user's phone";

/** The system prompt says the assistant runs on the phone; for publik it does not. */
export function cloudParams(params: ApiCompletionParams): ApiCompletionParams {
  const messages = params.messages;
  if (!messages?.length) {
    return params;
  }
  return {
    ...params,
    messages: messages.map(message =>
      message.role === 'system' && typeof message.content === 'string'
        ? {
            ...message,
            content: message.content.replace(PHONE_IDENTITY, CLOUD_IDENTITY),
          }
        : message,
    ),
  };
}

export class PublikEngine implements CompletionEngine {
  private current: CompletionEngine | null = null;
  private stopped = false;

  constructor(private readonly deps: PublikEngineDeps) {}

  async completion(
    params: ApiCompletionParams,
    callback?: (data: CompletionStreamData) => void,
  ): Promise<CompletionResult> {
    const reason = this.deps.localReason();
    if (reason) {
      const local = this.deps.local();
      if (!local) {
        throw new Error(
          publikErrorText(
            0,
            reason === 'offline'
              ? OFFLINE_NO_LOCAL
              : 'This is a private chat, and the model on this phone is not ready yet.',
          ),
        );
      }
      if (reason === 'offline') {
        this.deps.onOfflineFallback?.();
      }
      this.current = local;
      return local.completion(params, callback);
    }
    this.current = this.deps.remote;
    this.stopped = false;
    const lifecycle = this.deps.lifecycle ?? appLifecycle;
    const watch = lifecycle.watch();
    let shown = false;
    const send = () =>
      lifecycle.keepRunning(() =>
        this.deps.remote.completion(cloudParams(params), data => {
          shown = true;
          callback?.(data);
        }),
      );
    try {
      try {
        return await send();
      } catch (error) {
        // Cut off because the app left the screen, before anything showed:
        // send it again once the person is back. Errors publik itself
        // returned (a status) and Stop are not retried.
        if (
          this.stopped ||
          shown ||
          !watch.away() ||
          error instanceof RemoteHttpError
        ) {
          throw error;
        }
        await lifecycle.untilForeground();
        if (this.stopped) {
          throw error;
        }
        return await send();
      }
    } catch (error) {
      throw await this.tag(error);
    } finally {
      watch.stop();
      this.current = null;
    }
  }

  async stopCompletion(): Promise<void> {
    this.stopped = true;
    await this.current?.stopCompletion();
  }

  private async tag(error: unknown): Promise<unknown> {
    if (error instanceof RemoteHttpError) {
      const url =
        error.status === 402
          ? await this.deps.topUpUrl?.().catch(() => null)
          : null;
      return new Error(
        publikErrorText(
          error.status,
          error.serverMessage ?? `publik could not answer (${error.status}).`,
          url,
        ),
      );
    }
    if (error instanceof Error && /^Unauthorized/.test(error.message)) {
      return new Error(
        publikErrorText(
          401,
          'publik did not accept the key of this phone. Sign out of publik in Settings and sign in again.',
        ),
      );
    }
    return error;
  }
}
