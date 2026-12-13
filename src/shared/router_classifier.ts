import type { RouteClassification } from './types.ts';

const VIDEO_SOCIAL_HOSTS: Array<{ pattern: RegExp; platform: string }> = [
  { pattern: /(^|\.)youtube\.com$/i, platform: 'YouTube' },
  { pattern: /(^|\.)youtu\.be$/i, platform: 'YouTube' },
  { pattern: /(^|\.)instagram\.com$/i, platform: 'Instagram' },
  { pattern: /(^|\.)facebook\.com$/i, platform: 'Facebook' },
  { pattern: /(^|\.)fb\.watch$/i, platform: 'Facebook' },
  { pattern: /(^|\.)tiktok\.com$/i, platform: 'TikTok' },
  { pattern: /(^|\.)x\.com$/i, platform: 'X' },
  { pattern: /(^|\.)twitter\.com$/i, platform: 'X' },
];

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.tif', '.tiff', '.bmp']);

function getFileExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx >= 0 ? fileName.slice(dotIdx).toLowerCase() : '';
}

export function classifyFileInput(fileName: string, mimeType?: string): RouteClassification {
  const ext = getFileExtension(fileName);
  const normalizedMime = (mimeType ?? '').toLowerCase();

  if (normalizedMime === 'application/pdf' || ext === '.pdf') {
    return {
      kind: 'pdf_document',
      routeLabel: 'PDF Document',
      primaryAdapter: 'pdf_ocr_adapter',
      isValid: true,
    };
  }

  if (normalizedMime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    return {
      kind: 'scanned_image',
      routeLabel: 'Scanned Document / Image',
      primaryAdapter: 'pdf_ocr_adapter',
      isValid: true,
    };
  }

  return {
    kind: 'unknown',
    routeLabel: 'Unsupported File Type',
    primaryAdapter: 'pdf_ocr_adapter',
    isValid: false,
    reason: 'Supported uploads are PDF documents (.pdf) and scanned images (.png, .jpg, .webp, .tiff).',
  };
}

export function classifyUrlInput(rawUrl: string): RouteClassification {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      kind: 'unknown',
      routeLabel: 'Awaiting Input',
      primaryAdapter: 'web_adapter',
      isValid: false,
      reason: 'Enter a webpage or video URL, or drop a document.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      kind: 'unknown',
      routeLabel: 'Invalid URL',
      primaryAdapter: 'web_adapter',
      isValid: false,
      reason: 'Provide a full URL starting with https:// or http://.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      kind: 'unknown',
      routeLabel: 'Unsupported Protocol',
      primaryAdapter: 'web_adapter',
      isValid: false,
      reason: 'Only http:// and https:// URLs are supported.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  for (const entry of VIDEO_SOCIAL_HOSTS) {
    if (entry.pattern.test(host)) {
      return {
        kind: 'video_social_url',
        routeLabel: `${entry.platform} Video / Post`,
        primaryAdapter: 'video_adapter',
        fallbackAdapter: 'whisper_fallback',
        platformName: entry.platform,
        isValid: true,
      };
    }
  }

  return {
    kind: 'webpage_url',
    routeLabel: 'Webpage URL',
    primaryAdapter: 'web_adapter',
    isValid: true,
  };
}
