export type InputKind = 'webpage_url' | 'video_social_url' | 'pdf_document' | 'scanned_image' | 'unknown';

export type AdapterId =
  | 'web_adapter'
  | 'pdf_ocr_adapter'
  | 'video_adapter'
  | 'whisper_fallback';

export type AdapterIntegrationState = 'awaiting_repo' | 'ready';

export type EngineLabel =
  | 'Crawl4AI Web'
  | 'Marker PDF/OCR'
  | 'yt-dlp Captions'
  | 'yt-dlp + Faster-Whisper';

export interface RouteClassification {
  kind: InputKind;
  routeLabel: string;
  primaryAdapter: AdapterId;
  fallbackAdapter?: AdapterId;
  platformName?: string;
  isValid: boolean;
  reason?: string;
}

export interface EnumeratedImage {
  /** Sequential filename, e.g. img_001.png */
  fileName: string;
  /** Relative path inside ZIP and Markdown, e.g. images/img_001.png */
  relativePath: string;
  /** Markdown alt text, e.g. img_001 */
  altText: string;
  /** Base64-encoded PNG data (without data URL prefix) for preview & ZIP export */
  base64Png: string;
  /** Original source caption or URL if available */
  sourceLabel?: string;
}

export interface ExtractionResult {
  id: string;
  sourceLabel: string;
  documentTitle: string;
  engineLabel: EngineLabel;
  classification: RouteClassification;
  markdown: string;
  images: EnumeratedImage[];
  createdAt: string;
  isScaffoldResponse: boolean;
}

export interface AdapterDescriptor {
  id: AdapterId;
  title: string;
  repositoryName: string;
  handles: string;
  status: AdapterIntegrationState;
  fallbackFor?: AdapterId;
}
