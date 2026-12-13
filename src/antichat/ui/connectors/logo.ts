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
  const key = found?.slug ?? app.slug;
  return key ? composioLogo(key) : undefined;
}
