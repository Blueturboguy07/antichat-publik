/** What a downloaded logo is, kept apart from the view so tests can use it. */

/** An SVG as text, or a picture (PNG, JPEG, ICO) the image view draws. */
export type Logo = {svg: string} | {picture: true};

const percent = (value: string) =>
  Math.max(0, Math.min(255, Math.round((parseFloat(value) / 100) * 255)));

/**
 * Makes a downloaded logo drawable, or says it is not (null). Exported
 * drawings often write colours as `rgb(0%, 36.5%, 72.9%)`, which the SVG
 * renderer on iOS draws as nothing: those become plain numbers.
 */
export function drawableSvg(source: string): string | null {
  const start = source.indexOf('<svg');
  if (
    start < 0 ||
    !/<(path|rect|circle|ellipse|polygon|polyline|line|use|image|text)\b/.test(
      source,
    )
  ) {
    return null;
  }
  return (
    source
      .slice(start)
      // Whitespace written as character references (`&#10;` inside path
      // data) makes the native SVG parser throw: plain spaces instead.
      .replace(/&#(?:x0*(?:9|a|d|20)|0*(?:9|10|13|32));/gi, ' ')
      .replace(
        /rgb\(\s*([\d.]+)%\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*\)/g,
        (_all, r, g, b) => `rgb(${percent(r)},${percent(g)},${percent(b)})`,
      )
  );
}

/** What a downloaded logo is: drawable SVG, a picture, or nothing. */
export function logoFrom(contentType: string, body: string): Logo | null {
  const svg = drawableSvg(body);
  if (svg) {
    return {svg};
  }
  // Some toolkits' logos are PNG, JPEG or ICO files, not SVG.
  return /svg|html|json|text\//i.test(contentType) || body.includes('<svg')
    ? null
    : {picture: true};
}
