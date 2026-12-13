import {runAgent} from '../AgentRunner';
import type {AgentEvent} from '../AgentRunner.types';
import type {CompletionEngine} from '../../../utils/completionTypes';
import {watchStep} from '../../../antichat/engine/prompt/hygiene/stepWatch';

const tools = [
  {
    type: 'function',
    function: {name: 'connect_app', description: '', parameters: {}},
  },
];

async function collect(options: Parameters<typeof runAgent>[0]) {
  const events: AgentEvent[] = [];
  for await (const event of runAgent(options)) {
    events.push(event);
  }
  return events;
}

describe('runAgent ANTICHAT stops', () => {
  it('cuts a thought that loops and answers once more with thinking off', async () => {
    const calls: any[] = [];
    const engine: CompletionEngine = {
      completion: jest.fn(async (params: any, onData: any) => {
        calls.push(params);
        if (calls.length === 1) {
          for (let i = 0; i < 400; i++) {
            onData?.({reasoning_content: 'Let me check the list again.\n'});
          }
          return {text: '', content: ''} as any;
        }
        onData?.({content: 'Here it is.'});
        return {text: 'Here it is.', content: 'Here it is.'} as any;
      }),
      stopCompletion: jest.fn(async () => {}),
    };
    const events = await collect({
      engine,
      initialParams: {messages: [{role: 'user', content: 'hi'}], tools} as any,
      allowedTalentNames: ['connect_app'],
      talentLookup: () => undefined,
      messageId: 'm',
      triggerMarkers: [],
      watchStep: step => watchStep(step),
    });
    expect(engine.stopCompletion).toHaveBeenCalled();
    expect(calls).toHaveLength(2);
    expect(calls[1].enable_thinking).toBe(false);
    expect(calls[1].tools).toBeUndefined();
    expect(events.some(e => e.type === 'run_finished')).toBe(true);
  });

  it('ends the run at a card for the user', async () => {
    const engine: CompletionEngine = {
      completion: jest.fn(
        async () =>
          ({
            text: '',
            content: '',
            tool_calls: [
              {
                id: 'c1',
                type: 'function',
                function: {name: 'connect_app', arguments: '{"app":"Gmail"}'},
              },
            ],
          }) as any,
      ),
      stopCompletion: jest.fn(async () => {}),
    };
    const execute = jest.fn(
      async () =>
        ({type: 'text', summary: 'Not connected yet', endsRun: true}) as any,
    );
    await collect({
      engine,
      initialParams: {messages: [], tools} as any,
      allowedTalentNames: ['connect_app'],
      talentLookup: () => ({
        name: 'connect_app',
        execute,
        toToolDefinition: () => ({}) as any,
      }),
      messageId: 'm',
      triggerMarkers: [],
    });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(engine.completion).toHaveBeenCalledTimes(1);
  });
});

describe('watchStep', () => {
  it('lets a normal thought and answer run', () => {
    expect(
      watchStep({content: 'The answer is 4.', reasoning: 'Two plus two.'}),
    ).toBeNull();
  });
  it('cuts thinking past the budget with no answer', () => {
    expect(
      watchStep(
        {content: '', reasoning: 'word '.repeat(2000)},
        {budgetChars: 8000},
      ),
    ).toBe('cut');
  });
  it('stops an answer that repeats itself', () => {
    expect(
      watchStep({
        content: 'I will check that for you now.\n'.repeat(12),
        reasoning: '',
      }),
    ).toBe('stop');
  });
});

describe('runAgent ANTICHAT tools found mid-run', () => {
  it('offers a tool switched on by search_tools from the next step', async () => {
    const seen: string[][] = [];
    const steps = [
      {
        tool_calls: [
          {
            id: 'a',
            type: 'function',
            function: {name: 'search_tools', arguments: '{"query":"mail"}'},
          },
        ],
      },
      {
        tool_calls: [
          {
            id: 'b',
            type: 'function',
            function: {
              name: 'COMPOSIO_SEARCH_TOOLS',
              arguments: '{"query":"mail"}',
            },
          },
        ],
      },
      {content: 'Je hebt 1 nieuwe mail.'},
    ];
    let i = 0;
    const engine: CompletionEngine = {
      completion: jest.fn(async (params: any) => {
        seen.push((params.tools ?? []).map((tool: any) => tool.function.name));
        return {text: '', content: '', ...steps[i++]} as any;
      }),
      stopCompletion: jest.fn(async () => {}),
    };
    const composio = jest.fn(
      async () => ({type: 'text', summary: 'found GMAIL_FETCH_EMAILS'}) as any,
    );
    const definition = (name: string) => ({
      type: 'function',
      function: {name, description: '', parameters: {}},
    });
    await collect({
      engine,
      initialParams: {messages: [], tools: [definition('search_tools')]} as any,
      allowedTalentNames: ['search_tools'],
      talentLookup: name => ({
        name,
        execute:
          name === 'search_tools'
            ? jest.fn(
                async () => ({type: 'text', summary: 'Found 1 tool.'}) as any,
              )
            : composio,
        toToolDefinition: () => definition(name) as any,
      }),
      messageId: 'm',
      triggerMarkers: [],
      moreTools: offered =>
        offered.includes('COMPOSIO_SEARCH_TOOLS')
          ? []
          : [definition('COMPOSIO_SEARCH_TOOLS') as any],
    });
    expect(seen[1]).toContain('COMPOSIO_SEARCH_TOOLS');
    expect(composio).toHaveBeenCalledTimes(1);
  });
});
