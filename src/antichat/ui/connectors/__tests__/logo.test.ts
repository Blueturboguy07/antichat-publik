import {logoOf} from '../logo';
import {logoFrom} from '../logoKind';

describe('logoOf', () => {
  it('uses the directory logo, else Composio’s address for the slug', () => {
    const kits = [{slug: 'gmail', name: 'Gmail', logo: 'https://x/gmail.svg'}];
    expect(logoOf(kits, {slug: 'GMAIL'})).toBe('https://x/gmail.svg');
    expect(logoOf(kits, {name: 'gmail'})).toBe('https://x/gmail.svg');
    expect(logoOf([], {slug: 'mailchimp'})).toBe(
      'https://logos.composio.dev/api/mailchimp',
    );
    // No directory yet: the name gives Composio's slug.
    expect(logoOf([], {name: 'Miro'})).toBe(
      'https://logos.composio.dev/api/miro',
    );
    expect(logoOf([], {name: 'Google Sheets'})).toBe(
      'https://logos.composio.dev/api/googlesheets',
    );
    expect(logoOf([], {name: ' '})).toBeUndefined();
  });
});

describe('logoFrom', () => {
  it('draws SVG as SVG and other files as a picture', () => {
    expect(
      logoFrom(
        'image/svg+xml',
        '<svg><g clip-path="url(#a)"><path d="M0 0"/></g></svg>',
      ),
    ).toEqual({
      svg: '<svg><g clip-path="url(#a)"><path d="M0 0"/></g></svg>',
    });
    expect(logoFrom('', '\u0089PNG...')).toEqual({picture: true});
    expect(logoFrom('text/html', '<html>404</html>')).toBeNull();
  });
});
