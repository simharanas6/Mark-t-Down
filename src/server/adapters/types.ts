import type { AdapterDescriptor, AdapterId, EngineLabel, RouteClassification } from '../../shared/types.ts';
import type { RawExtractedImage } from '../utils/image_enumerator.ts';

export interface AdapterInput {
  url?: string;
  file?: {
    originalName: string;
    mimeType: string;
    buffer: Buffer;
  };
  audioFilePath?: string;
  whisperModelSize?: string;
  language?: string;
  classification: RouteClassification;
}

export interface AdapterRawOutput {
  title?: string;
  engineLabel?: EngineLabel;
  rawMarkdown: string;
  rawImages: RawExtractedImage[];
  isScaffoldResponse: boolean;
}

export interface ExtractionAdapter {
  readonly descriptor: AdapterDescriptor;
  execute(input: AdapterInput): Promise<AdapterRawOutput>;
}

export type AdapterRegistry = Record<AdapterId, ExtractionAdapter>;
