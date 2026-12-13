import {labelOf} from '../toolActivity';

const started = (
  name: string,
  args: Record<string, unknown>,
  label = 'Searching the web',
) =>
  ({
    type: 'started',
    turnId: 't',
    callId: 'c',
    name,
    at: 0,
    args,
    label,
  }) as const;

describe('labelOf', () => {
  it('names the connected app, else uses the tool label', () => {
    expect(
      labelOf(
        started('COMPOSIO_MULTI_EXECUTE_TOOL', {
          tools: [{tool_slug: 'GMAIL_SEND_EMAIL'}],
        }),
      ),
    ).toBe('Using Gmail');
    expect(
      labelOf(
        started('COMPOSIO_MULTI_EXECUTE_TOOL', {
          tools: [{tool_slug: 'GOOGLECALENDAR_LIST'}],
        }),
      ),
    ).toBe('Using Google Calendar');
    expect(labelOf(started('COMPOSIO_SEARCH_TOOLS', {}))).toBe(
      'Looking for the right action',
    );
    expect(labelOf(started('web_search', {query: 'x'}))).toBe(
      'Searching the web',
    );
  });
});
