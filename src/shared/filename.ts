/**
 * Extracts a human-readable title from Markdown H1 heading if present,
 * otherwise falls back to an explicit title or source label.
 */
export function extractDocumentTitle(
  markdown: string,
  explicitTitle?: string,
  fallbackSource?: string,
): string {
  if (explicitTitle && explicitTitle.trim()) {
    return explicitTitle.trim();
  }
  const h1Match = markdown.match(/^#\s+(.+)$/m);
  if (h1Match?.[1]?.trim()) {
    return h1Match[1].trim();
  }
  if (fallbackSource && fallbackSource.trim()) {
    try {
      const parsed = new URL(fallbackSource.trim());
      const pathLeaf = parsed.pathname.split('/').filter(Boolean).pop();
      return pathLeaf || parsed.hostname || 'document';
    } catch {
      return fallbackSource.replace(/\.[^.]+$/, '').trim() || 'document';
    }
  }
  return 'document';
}

/**
 * Sanitizes any document title into a safe lowercase slug suitable for
 * `<sanitized_title>_marktdown.zip` and `<sanitized_title>.md`.
 */
export function sanitizeTitleSlug(rawTitle: string): string {
  const cleaned = rawTitle
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);

  return cleaned || 'document';
}

export function buildZipArchiveFilename(
  markdown: string,
  explicitTitle?: string,
  fallbackSource?: string,
): string {
  const title = extractDocumentTitle(markdown, explicitTitle, fallbackSource);
  return `${sanitizeTitleSlug(title)}_marktdown.zip`;
}

export function buildMarkdownFilename(
  markdown: string,
  explicitTitle?: string,
  fallbackSource?: string,
): string {
  const title = extractDocumentTitle(markdown, explicitTitle, fallbackSource);
  return `${sanitizeTitleSlug(title)}.md`;
}
