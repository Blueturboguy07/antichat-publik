/** Composio's own logo address for an app, the one the directory lists. */
export const composioLogo = (slug: string) =>
  `https://logos.composio.dev/api/${encodeURIComponent(slug.toLowerCase())}`;

/**
 * The logo of an app by slug or name: the directory's when it is loaded,
 * else Composio's address for the slug, so a chat card shows the real logo
 * even before the Connectors screen was ever opened.
 */
export function logoOf(
  toolkits: readonly {slug: string; name: string; logo?: string}[],
  app: {slug?: string | null; name?: string},
): string | undefined {
  const slug = app.slug?.toLowerCase();
  const name = app.name?.toLowerCase();
  const found = toolkits.find(
    toolkit =>
      (slug && toolkit.slug.toLowerCase() === slug) ||
      (name && toolkit.name.toLowerCase() === name),
  );
  if (found?.logo) {
    return found.logo;
  }
  // Not in the loaded directory (or none loaded yet): Composio's slugs are
  // the app's name in lower case without spaces ("Google Sheets" →
  // googlesheets), so the name finds the logo too.
  const key = found?.slug ?? app.slug ?? slugOfName(app.name);
  return key ? composioLogo(key) : undefined;
}

/** "Google Sheets" → "googlesheets"; null when nothing is left. */
export function slugOfName(name?: string): string | null {
  const slug = (name ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '');
  return slug || null;
}
