import {RemoteHttpError} from '../../utils/errors';
import {
  PublikEngine,
  cloudParams,
  parsePublikError,
  publikErrorText,
} from '../engine';

const answer = (text: string) => ({text, content: text}) as any;

function engines() {
  const remote = {
    completion: jest.fn(async (_params: any) => answer('cloud')),
    stopCompletion: jest.fn(async () => undefined),
  };
  const local = {
    completion: jest.fn(async (_params: any) => answer('phone')),
    stopCompletion: jest.fn(async () => undefined),
  };
  return {remote, local};
}

describe('publik error text', () => {
  it('round-trips status, link and message', () => {
    const text = `Completion failed: ${publikErrorText(402, 'No credit left.', 'https://publikhq.com/claim/AB')}`;
    expect(parsePublikError(text)).toEqual({
      status: 402,
      url: 'https://publikhq.com/claim/AB',
      message: 'No credit left.',
    });
  });

  it('keeps links to other sites out', () => {
    const text = publikErrorText(402, 'x', 'https://evil.example/pay');
    expect(parsePublikError(text)?.url).toBeNull();
  });

  it('ignores every other error', () => {
    expect(parsePublikError('Completion failed: out of memory')).toBeNull();
    expect(parsePublikError(undefined)).toBeNull();
  });
});

describe('cloudParams', () => {
  it('tells a cloud model it does not run on the phone', () => {
    const params = cloudParams({
      messages: [
        {
          role: 'system',
          content:
            "You are AntiChat, a private AI assistant that runs entirely on the user's phone.",
        },
        {role: 'user', content: "runs entirely on the user's phone"},
      ],
    } as any);
    expect(params.messages?.[0].content).toContain('cloud model on publik');
    expect(params.messages?.[1].content).toBe(
      "runs entirely on the user's phone",
    );
  });
});

describe('PublikEngine', () => {
  it('sends a normal chat to publik', async () => {
    const {remote, local} = engines();
    const engine = new PublikEngine({
      remote,
      local: () => local,
      localReason: () => null,
    });
    await expect(engine.completion({messages: []} as any)).resolves.toEqual(
      answer('cloud'),
    );
    expect(local.completion).not.toHaveBeenCalled();
  });

  it('keeps a private chat on the phone, without a note', async () => {
    const {remote, local} = engines();
    const note = jest.fn();
    const engine = new PublikEngine({
      remote,
      local: () => local,
      localReason: () => 'private',
      onOfflineFallback: note,
    });
    await expect(engine.completion({} as any)).resolves.toEqual(
      answer('phone'),
    );
    expect(remote.completion).not.toHaveBeenCalled();
    expect(note).not.toHaveBeenCalled();
  });

  it('answers on the phone when offline, with a note', async () => {
    const {remote, local} = engines();
    const note = jest.fn();
    const engine = new PublikEngine({
      remote,
      local: () => local,
      localReason: () => 'offline',
      onOfflineFallback: note,
    });
    await engine.completion({} as any);
    expect(note).toHaveBeenCalledTimes(1);
    expect(remote.completion).not.toHaveBeenCalled();
  });

  it('explains when offline and no model is on the phone', async () => {
    const {remote} = engines();
    const engine = new PublikEngine({
      remote,
      local: () => null,
      localReason: () => 'offline',
    });
    const error = await engine.completion({} as any).catch(e => e);
    expect(parsePublikError(error.message)?.message).toMatch(/offline/);
  });

  it('tags a 402 with publik message and the top-up link', async () => {
    const {remote, local} = engines();
    remote.completion.mockRejectedValueOnce(
      new RemoteHttpError('Server error: 402', 402, 'Not enough credit.'),
    );
    const engine = new PublikEngine({
      remote,
      local: () => local,
      localReason: () => null,
      topUpUrl: async () => 'https://publikhq.com/wallet/add',
    });
    const error = await engine.completion({} as any).catch(e => e);
    expect(parsePublikError(error.message)).toEqual({
      status: 402,
      message: 'Not enough credit.',
      url: 'https://publikhq.com/wallet/add',
    });
  });

  it('tags a refused key', async () => {
    const {remote, local} = engines();
    remote.completion.mockRejectedValueOnce(
      new Error('Unauthorized: Invalid or missing API key'),
    );
    const engine = new PublikEngine({
      remote,
      local: () => local,
      localReason: () => null,
    });
    const error = await engine.completion({} as any).catch(e => e);
    expect(parsePublikError(error.message)?.status).toBe(401);
  });

  it('stops whichever engine is answering', async () => {
    const {remote, local} = engines();
    let release: () => void = () => undefined;
    remote.completion.mockImplementationOnce(
      () => new Promise(resolve => (release = () => resolve(answer('x')))),
    );
    const engine = new PublikEngine({
      remote,
      local: () => local,
      localReason: () => null,
    });
    const running = engine.completion({} as any);
    await engine.stopCompletion();
    expect(remote.stopCompletion).toHaveBeenCalled();
    release();
    await running;
  });
});

describe('cloud answer while the app is away', () => {
  function lifecycle(away: boolean) {
    let back: () => void = () => undefined;
    const life = {
      kept: 0,
      watch: () => ({away: () => away, stop: () => undefined}),
      untilForeground: jest.fn(
        () => new Promise<void>(resolve => (back = resolve)),
      ),
      keepRunning: async <T>(work: () => Promise<T>) => {
        life.kept += 1;
        return work();
      },
      comeBack: () => back(),
    };
    return life;
  }

  function engineWith(life: ReturnType<typeof lifecycle>) {
    const {remote, local} = engines();
    const engine = new PublikEngine({
      remote,
      local: () => local,
      localReason: () => null,
      lifecycle: life,
    });
    return {engine, remote};
  }

  it('asks for background time for every cloud request', async () => {
    const life = lifecycle(false);
    const {engine} = engineWith(life);
    await engine.completion({messages: []} as any);
    expect(life.kept).toBe(1);
  });

  it('sends again once back when cut off before anything showed', async () => {
    const life = lifecycle(true);
    const {engine, remote} = engineWith(life);
    remote.completion.mockRejectedValueOnce(new Error('Network error'));
    const result = engine.completion({messages: []} as any);
    await new Promise(r => setTimeout(r, 0));
    expect(remote.completion).toHaveBeenCalledTimes(1);
    life.comeBack();
    await expect(result).resolves.toEqual(answer('cloud'));
    expect(remote.completion).toHaveBeenCalledTimes(2);
  });

  it('does not resend when the app never left', async () => {
    const life = lifecycle(false);
    const {engine, remote} = engineWith(life);
    remote.completion.mockRejectedValueOnce(new Error('Network error'));
    await expect(engine.completion({messages: []} as any)).rejects.toThrow(
      'Network error',
    );
    expect(remote.completion).toHaveBeenCalledTimes(1);
  });

  it('does not resend once part of the answer showed', async () => {
    const life = lifecycle(true);
    const {engine, remote} = engineWith(life);
    remote.completion.mockImplementationOnce(async (_p: any, cb?: any) => {
      cb?.({token: 'Hel'});
      throw new Error('Network error');
    });
    await expect(
      engine.completion({messages: []} as any, () => undefined),
    ).rejects.toThrow('Network error');
    expect(remote.completion).toHaveBeenCalledTimes(1);
  });

  it('does not resend after Stop or a publik error', async () => {
    const life = lifecycle(true);
    const {engine, remote} = engineWith(life);
    remote.completion.mockRejectedValueOnce(
      new RemoteHttpError('HTTP 402', 402, 'No credit left.'),
    );
    await expect(engine.completion({messages: []} as any)).rejects.toThrow();
    expect(remote.completion).toHaveBeenCalledTimes(1);

    remote.completion.mockImplementationOnce(async () => {
      await engine.stopCompletion();
      throw new Error('Completion aborted');
    });
    await expect(engine.completion({messages: []} as any)).rejects.toThrow(
      'Completion aborted',
    );
    expect(remote.completion).toHaveBeenCalledTimes(2);
  });
});
