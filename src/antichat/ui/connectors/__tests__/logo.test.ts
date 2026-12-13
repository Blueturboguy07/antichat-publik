import {logoOf} from '../logo';

describe('logoOf', () => {
  it('uses the directory logo, else Composio’s address for the slug', () => {
    const kits = [{slug: 'gmail', name: 'Gmail', logo: 'https://x/gmail.svg'}];
    expect(logoOf(kits, {slug: 'GMAIL'})).toBe('https://x/gmail.svg');
    expect(logoOf(kits, {name: 'gmail'})).toBe('https://x/gmail.svg');
    expect(logoOf([], {slug: 'mailchimp'})).toBe(
      'https://logos.composio.dev/api/mailchimp',
    );
    expect(logoOf([], {name: 'Unknown'})).toBeUndefined();
  });
});
