// publik edition: the top-bar model menu with a chosen cloud model. Choosing
// happens in Manage models ("Cloud hosted"); the menu shows the cloud model in
// use and offers the way back to the phone's model.
import {useEffect, useReducer} from 'react';
import {reaction} from 'mobx';

import type {MenuItem} from '../antichat/ui/primitives';
import {publikCloud, type PublikCloud} from './cloud';

const CLOUD_PREFIX = 'publik:';
const LOCAL = 'publik:local';
const MODEL_PREFIX = 'model:';
/** The chat TopBar's Unrestricted switch (`UNRESTRICTED_ITEM`): a mode of the phone's model. */
const UNRESTRICTED = 'mode:unrestricted';
const THINK = 'think';
/** The chat TopBar's Instant/Think section. */
const EFFORT = 'effort';

interface MenuState {
  title: string;
  items: MenuItem[];
  onSelect: (id: string) => void;
}

/** Cloud models listed in the menu; the rest are in Manage models. */
const MENU_CLOUD_MAX = 4;

/**
 * Pure: the menu with publik's cloud models (tests call it directly). Signed
 * in, outside a private chat, the menu lists the phone's model and a "publik
 * cloud" section; picking one there switches to it.
 */
export function withCloud(state: MenuState, cloud: PublikCloud): MenuState {
  const onSelect = (id: string) => {
    if (id === UNRESTRICTED) {
      // The switch is the phone's: a cloud model in use would go on
      // answering (with its refusals) behind an "Unrestricted" tick. Picking
      // it hands the chat back to the phone; already on there, it means
      // "answer with it", not "turn it off".
      const behindCloud = cloud.active;
      const on = state.items.some(item =>
        (item.children ?? []).some(c => c.id === UNRESTRICTED && c.checked),
      );
      cloud.deselect();
      if (!(behindCloud && on)) {
        state.onSelect(id);
      }
      return;
    }
    if (id === LOCAL) {
      cloud.deselect();
      return;
    }
    if (id.startsWith(CLOUD_PREFIX)) {
      cloud.select(id.slice(CLOUD_PREFIX.length));
      return;
    }
    if (id.startsWith(MODEL_PREFIX)) {
      cloud.deselect();
    }
    state.onSelect(id);
  };
  if (!cloud.key || cloud.isPrivate) {
    return {...state, onSelect};
  }
  const selected = cloud.active ? cloud.selected : null;
  const isPhone = (item: MenuItem) => item.id.startsWith(MODEL_PREFIX);
  const uncheck = (item: MenuItem): MenuItem =>
    selected && (isPhone(item) || item.id === UNRESTRICTED)
      ? {...item, checked: false}
      : item;
  // The phone's models are top-level items (ModelMenu) or one inline section
  // (the chat's TopBar); thinking is the phone model's, so it goes while a
  // cloud model answers.
  const kept = state.items
    .filter(item => !(selected && (item.id === THINK || item.id === EFFORT)))
    .map(item =>
      item.children
        ? {...item, children: item.children.map(uncheck)}
        : uncheck(item),
    );
  const hasPhone = (item: MenuItem) =>
    isPhone(item) || (item.children ?? []).some(isPhone);
  const listed = cloud.models.slice(0, MENU_CLOUD_MAX);
  if (selected && !listed.some(model => model.id === selected.id)) {
    listed.push(selected);
  }
  const section: MenuItem = {
    id: 'publik',
    title: 'publik cloud',
    inline: true,
    children: listed.map(model => ({
      id: `${CLOUD_PREFIX}${model.id}`,
      title: model.name,
      subtitle: 'Runs in publik’s cloud',
      checked: selected?.id === model.id,
      disabled: cloud.isLocked(model.id),
    })),
  };
  const lastPhone = kept.reduce((at, item, i) => (hasPhone(item) ? i : at), -1);
  const items: MenuItem[] =
    lastPhone >= 0
      ? [...kept.slice(0, lastPhone + 1), section, ...kept.slice(lastPhone + 1)]
      : [
          {
            id: LOCAL,
            title: 'On this phone',
            icon: 'phone' as const,
            checked: !selected,
          },
          section,
          ...kept,
        ];
  return {title: selected ? selected.name : state.title, items, onSelect};
}

/** The hook ModelMenu calls on its state. */
export function usePublikMenu(state: MenuState): MenuState {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(
    () =>
      reaction(
        () => [
          publikCloud.key,
          publikCloud.selectedId,
          publikCloud.active,
          publikCloud.models,
        ],
        refresh,
      ),
    [],
  );
  return withCloud(state, publikCloud);
}
