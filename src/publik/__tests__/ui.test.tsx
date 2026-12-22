import '../../antichat/testing/setup';

import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react-native';

const mockCloud = {
  key: 'pk_test' as string | null,
  models: [
    {id: 'publik-fast', name: 'publik Fast', description: 'Quick', tier: true},
    {
      id: 'anthropic/claude-sonnet-4-6',
      name: 'Claude Sonnet 4.6',
      description: 'By Anthropic',
      tier: false,
    },
  ],
  selectedId: null as string | null,
  isPrivate: false,
  get active() {
    return this.selectedId !== null && !this.isPrivate;
  },
  get selected() {
    return this.models.find(m => m.id === this.selectedId) ?? null;
  },
  isLocked: () => false,
  select: jest.fn(function (this: any, id: string) {
    this.selectedId = id;
  }),
  deselect: jest.fn(function (this: any) {
    this.selectedId = null;
  }),
};
jest.mock('../cloud', () => ({
  get publikCloud() {
    return mockCloud;
  },
}));

import {CloudModelsSection} from '../CloudModelsSection';
import {PublikStartScreen, START_MODEL} from '../PublikStartScreen';
import {GateView} from '../PublikGate';
import {PublikErrorExtra, publikErrorMessage} from '../chatUi';
import {publikErrorText} from '../engine';
import {withCloud} from '../menu';
import {gateScreen} from '../publik';

beforeEach(() => {
  mockCloud.selectedId = null;
  mockCloud.isPrivate = false;
  mockCloud.select.mockClear();
  mockCloud.deselect.mockClear();
});

describe('gate screens', () => {
  it('draws Sign in with publik in the module’s words', () => {
    const press = jest.fn();
    render(<GateView screen={gateScreen('sign_in', null)} onPress={press} />);
    expect(screen.getAllByText('Sign in with publik')).toHaveLength(2);
    expect(
      screen.getByText(
        'This app uses your publik account. Tap Sign in with publik and sign in here. No browser opens.',
      ),
    ).toBeTruthy();
    fireEvent.press(screen.getByTestId('publik-sign_in'));
    expect(press).toHaveBeenCalledWith('sign_in');
  });

  it('waits without any of the app while publik is asked', () => {
    render(<GateView screen={null} onPress={jest.fn()} />);
    expect(screen.getByTestId('publik-gate-wait')).toBeTruthy();
  });
});

describe('Cloud hosted', () => {
  it('lists publik models and picks one', () => {
    render(<CloudModelsSection />);
    expect(screen.getByText('Cloud hosted')).toBeTruthy();
    expect(screen.getByText('Claude Sonnet 4.6')).toBeTruthy();
    fireEvent.press(screen.getByTestId('cloud-model-use-publik-fast'));
    expect(mockCloud.select).toHaveBeenCalledWith('publik-fast');
  });

  it('is off in a private chat', () => {
    mockCloud.isPrivate = true;
    render(<CloudModelsSection />);
    expect(screen.queryByTestId('cloud-model-use-publik-fast')).toBeNull();
    expect(screen.getByText(/Off in this private chat/)).toBeTruthy();
  });
});

describe('model menu', () => {
  const base = {
    title: 'AntiChat',
    items: [
      {id: 'model:smart', title: 'Smart', checked: true},
      {id: 'think', title: 'Think longer'},
      {id: 'manage', title: 'Manage models'},
    ],
    onSelect: jest.fn(),
  };

  it('lists the cloud models next to the phone’s model', () => {
    const menu = withCloud(base, mockCloud as any);
    expect(menu.title).toBe('AntiChat');
    expect(menu.items.map(i => i.id)).toEqual([
      'model:smart',
      'publik',
      'think',
      'manage',
    ]);
    expect(menu.items[0].checked).toBe(true);
    expect(menu.items[1].children?.map(i => i.title)).toEqual([
      'publik Fast',
      'Claude Sonnet 4.6',
    ]);
    menu.onSelect('publik:anthropic/claude-sonnet-4-6');
    expect(mockCloud.select).toHaveBeenCalledWith(
      'anthropic/claude-sonnet-4-6',
    );
  });

  it('shows the cloud model in use and the way back', () => {
    mockCloud.selectedId = 'publik-fast';
    const menu = withCloud(base, mockCloud as any);
    expect(menu.title).toBe('publik Fast');
    expect(menu.items.map(i => i.id)).toEqual([
      'model:smart',
      'publik',
      'manage',
    ]);
    expect(menu.items[0].checked).toBe(false);
    expect(menu.items[1].children?.[0].checked).toBe(true);
    menu.onSelect('model:smart');
    expect(mockCloud.deselect).toHaveBeenCalled();
    expect(base.onSelect).toHaveBeenCalledWith('model:smart');
  });

  it('has no cloud section when not signed in', () => {
    mockCloud.key = null;
    const menu = withCloud(base, mockCloud as any);
    expect(menu.items).toBe(base.items);
    mockCloud.key = 'pk_test';
  });

  // The chat's TopBar: Instant/Think and the phone's models are inline sections.
  const topBar = {
    title: 'Smart',
    items: [
      {
        id: 'effort',
        title: 'Effort',
        inline: true,
        children: [
          {id: 'effort:fast', title: 'Instant', checked: true},
          {id: 'effort:think', title: 'Think'},
        ],
      },
      {
        id: 'mode',
        title: '',
        inline: true,
        children: [{id: 'unrestricted', title: 'Unrestricted'}],
      },
      {id: 'manage', title: 'Manage models'},
    ],
    onSelect: jest.fn(),
  };

  it('adds the cloud models to the chat’s top bar menu', () => {
    const menu = withCloud(topBar, mockCloud as any);
    expect(menu.items.map(i => i.id)).toEqual([
      'publik:local',
      'publik',
      'effort',
      'mode',
      'manage',
    ]);
    expect(menu.items[0].checked).toBe(true);
    menu.onSelect('effort:think');
    expect(topBar.onSelect).toHaveBeenCalledWith('effort:think');
  });

  it('names the top bar after the cloud model and drops Think', () => {
    mockCloud.selectedId = 'publik-fast';
    const withModels = {
      ...topBar,
      items: [
        topBar.items[0],
        {
          id: 'models',
          title: 'Models',
          inline: true,
          children: [
            {id: 'model:smart', title: 'Smart', checked: true},
            {id: 'model:fast', title: 'Fast'},
          ],
        },
        ...topBar.items.slice(1),
      ],
    };
    const menu = withCloud(withModels, mockCloud as any);
    expect(menu.title).toBe('publik Fast');
    expect(menu.items.map(i => i.id)).toEqual([
      'models',
      'publik',
      'mode',
      'manage',
    ]);
    expect(menu.items[0].children?.every(i => !i.checked)).toBe(true);
    expect(menu.items[1].children?.[0].checked).toBe(true);
  });

  it('follows the phone’s model in a private chat', () => {
    mockCloud.selectedId = 'publik-fast';
    mockCloud.isPrivate = true;
    expect(withCloud(base, mockCloud as any).title).toBe('AntiChat');
  });

  // publik report f4d8ed27: the Unrestricted switch is the phone's model; with
  // a cloud model in use it must hand the chat back to the phone.
  const withSwitch = (on: boolean) => ({
    ...topBar,
    onSelect: jest.fn(),
    items: [
      {
        id: 'mode',
        title: '',
        inline: true,
        children: [{id: 'mode:unrestricted', title: 'Unrestricted', checked: on}],
      },
      {id: 'manage', title: 'Manage models'},
    ],
  });

  it('Unrestricted behind a cloud model: unticked, and picking it goes back to the phone', () => {
    mockCloud.selectedId = 'publik-fast';
    const state = withSwitch(false);
    const menu = withCloud(state, mockCloud as any);
    const mode = menu.items.find(i => i.id === 'mode');
    expect(mode?.children?.[0].checked).toBe(false);
    menu.onSelect('mode:unrestricted');
    expect(mockCloud.deselect).toHaveBeenCalled();
    expect(state.onSelect).toHaveBeenCalledWith('mode:unrestricted');
  });

  it('Unrestricted already on for the phone: picking it behind a cloud model keeps it on', () => {
    mockCloud.selectedId = 'publik-fast';
    const state = withSwitch(true);
    const menu = withCloud(state, mockCloud as any);
    expect(menu.items.find(i => i.id === 'mode')?.children?.[0].checked).toBe(false);
    menu.onSelect('mode:unrestricted');
    expect(mockCloud.deselect).toHaveBeenCalled();
    expect(state.onSelect).not.toHaveBeenCalled();
  });

  it('Unrestricted on the phone alone: the switch works as before', () => {
    const state = withSwitch(true);
    const menu = withCloud(state, mockCloud as any);
    expect(menu.items.find(i => i.id === 'mode')?.children?.[0].checked).toBe(true);
    menu.onSelect('mode:unrestricted');
    expect(state.onSelect).toHaveBeenCalledWith('mode:unrestricted');
  });
});

describe('publik errors in the chat', () => {
  const error = {
    code: 'failed' as const,
    retryable: true,
    detail: `Completion failed: ${publikErrorText(402, 'You have no publik credit left.', 'https://publikhq.com/wallet/add')}`,
  };

  it('shows publik’s message and one link', () => {
    expect(publikErrorMessage(error)).toBe('You have no publik credit left.');
    render(<PublikErrorExtra error={error} />);
    expect(screen.getByTestId('publik-top-up')).toBeTruthy();
    expect(screen.getByText(/pick a model on this phone/)).toBeTruthy();
  });

  it('leaves other errors to the app', () => {
    const other = {code: 'failed' as const, retryable: true, detail: 'x'};
    expect(publikErrorMessage(other)).toBeNull();
    render(<PublikErrorExtra error={other} />);
    expect(screen.queryByTestId('publik-error-extra')).toBeNull();
  });
});

describe('first run start screen', () => {
  const model = {
    id: 'fake-small',
    displayName: 'Smart',
    downloadBytes: 2.3e9,
    fit: 'great',
  } as any;

  it('starts on publik cloud without a download', () => {
    const onCloud = jest.fn();
    const onDownload = jest.fn();
    render(
      <PublikStartScreen
        model={model}
        name="Smart"
        onCloud={onCloud}
        onDownload={onDownload}
        onOther={() => {}}
      />,
    );
    fireEvent.press(screen.getByText('Start with publik cloud'));
    expect(mockCloud.select).toHaveBeenCalledWith(START_MODEL);
    expect(onCloud).toHaveBeenCalledTimes(1);
    expect(onDownload).not.toHaveBeenCalled();
  });

  it('still offers the model for this phone', () => {
    const onDownload = jest.fn();
    render(
      <PublikStartScreen
        model={model}
        name="Smart"
        onCloud={() => {}}
        onDownload={onDownload}
        onOther={() => {}}
      />,
    );
    fireEvent.press(screen.getByTestId('pick-download'));
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it('waits for the publik key before the cloud can start', () => {
    mockCloud.key = null;
    render(
      <PublikStartScreen
        model={model}
        onCloud={() => {}}
        onDownload={() => {}}
        onOther={() => {}}
      />,
    );
    fireEvent.press(screen.getByText('Start with publik cloud'));
    expect(mockCloud.select).not.toHaveBeenCalledWith(START_MODEL);
    mockCloud.key = 'pk_test';
  });
});
