/**
 * TEST BUILDS ONLY. A fake connectors relay + Composio, in the app, so the
 * whole connector chain (Connect card → connected → "Using Gmail" → result →
 * answer) runs where nobody can sign in with OAuth: the emulator and device
 * labs. Metro bundles this file only when the build sets
 * ANTICHAT_RELAY_URL=fake://connectors (metro.config.js); every other build
 * gets `stub.ts`. The answers follow the shapes the real relay and Composio's
 * tool router return (see engine/mcp/__tests__/connectors.test.ts).
 */
import type {FetchLike} from '../../engine/mcp/client';

export const FAKE_RELAY_BASE = 'https://fake-relay.antichat.test';
export const fakeConnectorsAvailable = true;

const logo = (slug: string) => `https://logos.composio.dev/api/${slug}`;
const TOOLKITS = [
  ['gmail', 'Gmail', 'Read, search and send email.', 'email'],
  [
    'github',
    'GitHub',
    'Repositories, issues and pull requests.',
    'developer tools',
  ],
  ['miro', 'Miro', 'Boards and sticky notes.', 'collaboration'],
  ['outlook', 'Outlook', 'Microsoft email and calendar.', 'email'],
  ['notion', 'Notion', 'Pages and databases.', 'productivity'],
  ['slack', 'Slack', 'Channels and messages.', 'communication'],
].map(([slug, name, description, category]) => ({
  slug,
  name,
  description,
  categories: [category],
  auth: 'oauth2',
  logo: logo(slug),
}));

interface Action {
  slug: string;
  toolkit: string;
  description: string;
  properties: Record<string, {type: string; description?: string}>;
  required?: string[];
  words: RegExp;
  run: (args: Record<string, unknown>) => unknown;
}

const NOW = Date.now();
const iso = (hoursAgo: number) =>
  new Date(NOW - hoursAgo * 3_600_000).toISOString();
const MAILS = [
  {
    messageId: '19b1c2d3e4f5a6b7',
    threadId: '19b1c2d3e4f5a6b7',
    sender: 'Sam Peeters <sam.peeters@example.com>',
    to: 'me',
    subject: 'Zondag eten?',
    messageTimestamp: iso(3),
    labelIds: ['INBOX', 'UNREAD'],
    preview: {
      body: 'Hoi! Kom je zondag eten? Mama maakt stoofvlees. Laat iets weten.',
    },
  },
  {
    messageId: '19b1c2d3e4f5a6b8',
    threadId: '19b1c2d3e4f5a6b8',
    sender: 'GitHub <noreply@github.com>',
    to: 'me',
    subject: '[antichat] New release published: v1.0.6',
    messageTimestamp: iso(20),
    labelIds: ['INBOX', 'CATEGORY_UPDATES'],
    preview: {body: 'A new release was published in fjenn/antichat.'},
  },
];

const ACTIONS: Action[] = [
  {
    slug: 'GMAIL_FETCH_EMAILS',
    toolkit: 'gmail',
    description:
      'Fetch a list of email messages from Gmail, with optional search query and label filters.',
    properties: {
      query: {
        type: 'string',
        description: 'Gmail search query, e.g. is:unread',
      },
      max_results: {type: 'integer'},
      user_id: {type: 'string'},
    },
    words: /mail|inbox|e-?mail|bericht|nieuw|unread|message|sam/i,
    run: args => {
      const query = String(args.query ?? '').toLowerCase();
      const words = query
        .split(/\s+/)
        .filter(word => word && !word.includes(':'));
      const hits = MAILS.filter(mail =>
        words.every(word =>
          `${mail.sender} ${mail.subject} ${mail.preview.body}`
            .toLowerCase()
            .includes(word),
        ),
      );
      return {
        messages: hits,
        nextPageToken: null,
        resultSizeEstimate: hits.length,
      };
    },
  },
  {
    slug: 'GMAIL_SEND_EMAIL',
    toolkit: 'gmail',
    description:
      'Sends an email via Gmail to the given recipient with a subject and body.',
    properties: {
      recipient_email: {type: 'string'},
      subject: {type: 'string'},
      body: {type: 'string'},
    },
    required: ['recipient_email', 'body'],
    words: /send|stuur|mail|reply|antwoord/i,
    run: () => ({
      id: '19b1c2d3e4f5a6c0',
      threadId: '19b1c2d3e4f5a6c0',
      labelIds: ['SENT'],
    }),
  },
  {
    slug: 'GITHUB_GET_THE_AUTHENTICATED_USER',
    toolkit: 'github',
    description: 'Gets the profile of the authenticated GitHub user.',
    properties: {},
    words: /github|account|profile|who am i|user/i,
    run: () => ({
      login: 'test-user',
      name: 'Test User',
      public_repos: 2,
      html_url: 'https://github.com/test-user',
    }),
  },
  {
    slug: 'GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER',
    toolkit: 'github',
    description: 'Lists repositories the authenticated user can access.',
    properties: {per_page: {type: 'integer'}},
    words: /github|repo|project/i,
    run: () => [
      {
        full_name: 'test-user/notes',
        private: true,
        stargazers_count: 0,
        updated_at: iso(30),
      },
      {
        full_name: 'test-user/website',
        private: false,
        stargazers_count: 3,
        updated_at: iso(200),
      },
    ],
  },
  {
    slug: 'MIRO_GET_BOARDS',
    toolkit: 'miro',
    description: 'Lists the Miro boards the user can access.',
    properties: {},
    words: /miro|board/i,
    run: () => ({
      data: [{id: 'uXjVO1', name: 'Launch plan', modifiedAt: iso(5)}],
      total: 1,
    }),
  },
  {
    slug: 'OUTLOOK_OUTLOOK_LIST_MESSAGES',
    toolkit: 'outlook',
    description: 'Lists messages in the Outlook mailbox.',
    properties: {top: {type: 'integer'}},
    words: /outlook|hotmail/i,
    run: () => ({value: []}),
  },
];

const connections = new Map<
  string,
  {id: string; toolkit: string; status: string}
>();

const schemaOf = (action: Action) => ({
  toolkit: action.toolkit.toUpperCase(),
  tool_slug: action.slug,
  description: action.description,
  input_schema: {
    type: 'object',
    properties: action.properties,
    ...(action.required ? {required: action.required} : {}),
  },
});

/** Composio's tool router search: by use case, any language the words cover. */
function search(queries: Array<{use_case?: string}>) {
  const results = queries.map(query => {
    const text = String(query.use_case ?? '');
    const hits = ACTIONS.filter(
      action =>
        action.words.test(text) || text.toLowerCase().includes(action.toolkit),
    );
    return {
      use_case: text,
      primary_tool_slugs: hits.slice(0, 1).map(action => action.slug),
      related_tool_slugs: hits.slice(1, 4).map(action => action.slug),
      toolkits: [...new Set(hits.map(action => action.toolkit))],
    };
  });
  const slugs = new Set(
    results.flatMap(result => [
      ...result.primary_tool_slugs,
      ...result.related_tool_slugs,
    ]),
  );
  const used = ACTIONS.filter(action => slugs.has(action.slug));
  return {
    successful: true,
    data: {
      results,
      tool_schemas: Object.fromEntries(
        used.map(action => [action.slug, schemaOf(action)]),
      ),
      toolkit_connection_statuses: [
        ...new Set(used.map(action => action.toolkit)),
      ].map(toolkit => ({
        toolkit,
        has_active_connection: connections.get(toolkit)?.status === 'active',
      })),
    },
    error: null,
  };
}

function execute(
  tools: Array<{tool_slug?: string; arguments?: Record<string, unknown>}>,
) {
  return {
    successful: true,
    data: {
      results: tools.map(call => {
        const action = ACTIONS.find(
          item => item.slug === String(call.tool_slug).toUpperCase(),
        );
        if (!action) {
          return {
            tool_slug: call.tool_slug,
            error: `Tool ${call.tool_slug} not found`,
          };
        }
        if (connections.get(action.toolkit)?.status !== 'active') {
          return {
            tool_slug: action.slug,
            error: `No active connection found for toolkit ${action.toolkit}`,
          };
        }
        return {
          tool_slug: action.slug,
          response: {
            data: action.run(call.arguments ?? {}),
            successful: true,
            error: null,
          },
        };
      }),
      total_count: tools.length,
      success_count: tools.length,
    },
    error: null,
  };
}

const json = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) => {
  const text = body === undefined ? '' : JSON.stringify(body);
  const all: Record<string, string> = {
    'content-type': 'application/json',
    ...headers,
  };
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {get: (name: string) => all[name.toLowerCase()] ?? null},
    text: async () => text,
  };
};

let session = 0;

function mcp(body: string) {
  const message = JSON.parse(body || '{}');
  const reply = (result: unknown) =>
    json(
      200,
      {jsonrpc: '2.0', id: message.id, result},
      {'mcp-session-id': `fake-${session}`},
    );
  switch (message.method) {
    case 'initialize':
      session += 1;
      return reply({
        protocolVersion: '2025-06-18',
        capabilities: {tools: {}},
        serverInfo: {name: 'composio-tool-router', version: '1.0.0'},
      });
    case 'notifications/initialized':
      return json(202, undefined);
    case 'tools/list':
      return reply({
        tools: [
          'COMPOSIO_SEARCH_TOOLS',
          'COMPOSIO_GET_TOOL_SCHEMAS',
          'COMPOSIO_MULTI_EXECUTE_TOOL',
        ].map(name => ({name, inputSchema: {type: 'object', properties: {}}})),
      });
    case 'tools/call': {
      const {name, arguments: args = {}} = message.params ?? {};
      let result: unknown;
      if (name === 'COMPOSIO_SEARCH_TOOLS') {
        result = search(Array.isArray(args.queries) ? args.queries : []);
      } else if (name === 'COMPOSIO_GET_TOOL_SCHEMAS') {
        const wanted = new Set(
          (args.tool_slugs ?? []).map((slug: string) => slug.toUpperCase()),
        );
        result = {
          successful: true,
          data: {
            tool_schemas: Object.fromEntries(
              ACTIONS.filter(action => wanted.has(action.slug)).map(action => [
                action.slug,
                schemaOf(action),
              ]),
            ),
          },
        };
      } else if (name === 'COMPOSIO_MULTI_EXECUTE_TOOL') {
        result = execute(Array.isArray(args.tools) ? args.tools : []);
      } else {
        return reply({
          content: [{type: 'text', text: `Unknown tool ${name}`}],
          isError: true,
        });
      }
      return reply({
        content: [{type: 'text', text: JSON.stringify(result)}],
        isError: false,
      });
    }
    default:
      return reply({});
  }
}

/** Answers every request to FAKE_RELAY_BASE; everything else goes to `real`. */
export function fakeConnectorsFetch(real: FetchLike): FetchLike {
  return (async (url, init = {}) => {
    if (!url.startsWith(FAKE_RELAY_BASE)) {
      return real(url, init);
    }
    const path = url.slice(FAKE_RELAY_BASE.length).split('?')[0];
    const method = (init.method ?? 'GET').toUpperCase();
    // A beat of latency, like the network, so "Using Gmail" is visible.
    await new Promise(resolve => setTimeout(resolve, 600));
    if (path === '/v1/health') {
      return json(200, {ok: true, version: 'fake'});
    }
    if (path === '/v1/session' || path === '/v1/forget') {
      return json(200, {});
    }
    if (path === '/v1/toolkits') {
      return json(200, {toolkits: TOOLKITS}, {etag: '"fake-1"'});
    }
    if (path === '/v1/connections' && method === 'GET') {
      return json(200, {
        toolkits: ['gmail', 'github'],
        connections: [...connections.values()],
      });
    }
    if (path === '/v1/connections/link' && method === 'POST') {
      const toolkit = String(
        JSON.parse(init.body ?? '{}').toolkit ?? '',
      ).toLowerCase();
      const id = `ca_fake_${toolkit}`;
      // The hosted sign-in "succeeds" at once.
      connections.set(toolkit, {id, toolkit, status: 'active'});
      return json(200, {url: `${FAKE_RELAY_BASE}/signin/${toolkit}`, id});
    }
    if (path.startsWith('/v1/connections/') && method === 'DELETE') {
      const id = decodeURIComponent(path.split('/').pop() ?? '');
      [...connections.entries()]
        .filter(([, value]) => value.id === id)
        .forEach(([key]) => connections.delete(key));
      return json(200, {});
    }
    if (path === '/v1/mcp') {
      return mcp(init.body ?? '');
    }
    return json(404, {code: 'relay.notFound'});
  }) as FetchLike;
}

/** Test helper. */
export function resetFakeConnectors(): void {
  connections.clear();
}
