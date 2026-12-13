import crypto from 'node:crypto';
import { extractDocumentTitle } from '../../shared/filename.ts';
import { classifyFileInput, classifyUrlInput } from '../../shared/router_classifier.ts';
import type { AdapterDescriptor, AdapterId, EngineLabel, ExtractionResult } from '../../shared/types.ts';
import { pdfOcrAdapter } from '../adapters/pdf_ocr_adapter.ts';
import type { AdapterRegistry } from '../adapters/types.ts';
import { videoAdapter } from '../adapters/video_adapter.ts';
import { webAdapter } from '../adapters/web_adapter.ts';
import { whisperFallbackAdapter } from '../adapters/whisper_fallback.ts';
import { enumerateImages } from '../utils/image_enumerator.ts';
import { validateExternalHttpUrl } from '../utils/url_guard.ts';

const ADAPTER_REGISTRY: AdapterRegistry = {
  web_adapter: webAdapter,
  pdf_ocr_adapter: pdfOcrAdapter,
  video_adapter: videoAdapter,
  whisper_fallback: whisperFallbackAdapter,
};

function defaultEngineLabel(adapterId: AdapterId): EngineLabel {
  switch (adapterId) {
    case 'web_adapter':
      return 'Crawl4AI Web';
    case 'pdf_ocr_adapter':
      return 'Marker PDF/OCR';
    case 'video_adapter':
      return 'yt-dlp Captions';
    case 'whisper_fallback':
      return 'yt-dlp + Faster-Whisper';
  }
}

export function listAdapters(): AdapterDescriptor[] {
  return [
    webAdapter.descriptor,
    pdfOcrAdapter.descriptor,
    videoAdapter.descriptor,
    whisperFallbackAdapter.descriptor,
  ];
}

export async function routeAndExtractUrl(rawUrl: string): Promise<ExtractionResult> {
  const urlCheck = validateExternalHttpUrl(rawUrl);
  if (!urlCheck.ok) {
    throw new Error(urlCheck.error);
  }

  const normalizedUrl = urlCheck.url.toString();
  const classification = classifyUrlInput(normalizedUrl);
  if (!classification.isValid) {
    throw new Error(classification.reason ?? 'Unsupported URL input.');
  }

  const adapter = ADAPTER_REGISTRY[classification.primaryAdapter];
  const rawOutput = await adapter.execute({
    url: normalizedUrl,
    classification,
  });

  const enumerated = enumerateImages(rawOutput.rawMarkdown, rawOutput.rawImages);
  const documentTitle = extractDocumentTitle(enumerated.markdown, rawOutput.title, normalizedUrl);

  return {
    id: crypto.randomUUID(),
    sourceLabel: normalizedUrl,
    documentTitle,
    engineLabel: rawOutput.engineLabel ?? defaultEngineLabel(classification.primaryAdapter),
    classification,
    markdown: enumerated.markdown,
    images: enumerated.images,
    createdAt: new Date().toISOString(),
    isScaffoldResponse: rawOutput.isScaffoldResponse,
  };
}

export async function routeAndExtractFile(file: {
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<ExtractionResult> {
  const classification = classifyFileInput(file.originalName, file.mimeType);
  if (!classification.isValid) {
    throw new Error(classification.reason ?? 'Unsupported file type.');
  }

  const adapter = ADAPTER_REGISTRY[classification.primaryAdapter];
  const rawOutput = await adapter.execute({
    file,
    classification,
  });

  const enumerated = enumerateImages(rawOutput.rawMarkdown, rawOutput.rawImages);
  const documentTitle = extractDocumentTitle(
    enumerated.markdown,
    rawOutput.title,
    file.originalName,
  );

  return {
    id: crypto.randomUUID(),
    sourceLabel: file.originalName,
    documentTitle,
    engineLabel: rawOutput.engineLabel ?? defaultEngineLabel(classification.primaryAdapter),
    classification,
    markdown: enumerated.markdown,
    images: enumerated.images,
    createdAt: new Date().toISOString(),
    isScaffoldResponse: rawOutput.isScaffoldResponse,
  };
}
