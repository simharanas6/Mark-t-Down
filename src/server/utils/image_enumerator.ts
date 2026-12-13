import type { EnumeratedImage } from '../../shared/types.ts';

export interface RawExtractedImage {
  /** Placeholder token inside raw Markdown (e.g. `{{IMG_0}}` or original URL/path) */
  token: string;
  /** PNG binary buffer */
  pngBuffer: Buffer;
  /** Optional descriptive label from the source document */
  sourceLabel?: string;
}

export interface EnumeratedBundle {
  markdown: string;
  images: EnumeratedImage[];
}

/**
 * Normalizes extracted content images, figures, or video thumbnails into a
 * sequential `images/img_001.png`, `images/img_002.png`, ... layout and
 * injects matching relative Markdown links (`![img_001](images/img_001.png)`).
 */
export function enumerateImages(rawMarkdown: string, rawImages: RawExtractedImage[]): EnumeratedBundle {
  let normalizedMarkdown = rawMarkdown;
  const images: EnumeratedImage[] = [];

  rawImages.forEach((raw, index) => {
    const sequence = String(index + 1).padStart(3, '0');
    const altText = `img_${sequence}`;
    const fileName = `${altText}.png`;
    const relativePath = `images/${fileName}`;
    const markdownLink = `![${altText}](${relativePath})`;

    if (raw.token) {
      normalizedMarkdown = normalizedMarkdown.split(raw.token).join(markdownLink);
    }

    images.push({
      fileName,
      relativePath,
      altText,
      base64Png: raw.pngBuffer.toString('base64'),
      sourceLabel: raw.sourceLabel,
    });
  });

  return {
    markdown: normalizedMarkdown,
    images,
  };
}
