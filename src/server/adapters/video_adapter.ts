import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { EngineLabel } from '../../shared/types.ts';
import type { RawExtractedImage } from '../utils/image_enumerator.ts';
import type { AdapterInput, AdapterRawOutput, ExtractionAdapter } from './types.ts';
import {
  formatTranscriptParagraphs,
  transcribeAudioFile,
} from './whisper_fallback.ts';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const YTDLP_SCRIPT_PATH = path.resolve(__dirname, '../python/ytdlp_extract.py');

interface PythonYtDlpPayload {
  title?: string;
  creator?: string;
  description?: string;
  thumbnailPath?: string | null;
  nativeCaptions?: string;
  tempAudioFilePath?: string | null;
}

export interface VideoExtractionAssets {
  title?: string;
  creator?: string;
  description?: string;
  platform: string;
  sourceUrl: string;
  nativeCaptions?: string;
  tempAudioFilePath?: string;
  thumbnailPngBuffer?: Buffer;
  thumbnailLabel?: string;
  hasYtDlpExtraction: boolean;
}

function resolvePythonBinary(): string {
  const envBin = process.env.WHISPER_PYTHON_BIN?.trim();
  if (envBin && fs.existsSync(envBin)) {
    return envBin;
  }
  const venvPython = '/opt/whisper-venv/bin/python';
  if (fs.existsSync(venvPython)) {
    return venvPython;
  }
  return 'python3';
}

/**
 * Strips SRT/VTT headers, cue numbers, timestamps, and HTML/WebVTT styling tags,
 * then joins deduplicated caption lines into punctuated paragraphs.
 */
export function cleanNativeCaptions(rawCaptions: string): string {
  const lines = rawCaptions.split(/\r?\n/);
  const cleanedLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^(WEBVTT|Kind:|Language:|NOTE\b)/i.test(trimmed)) continue;
    if (/^\d+$/.test(trimmed)) continue;
    if (
      /^\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?/.test(
        trimmed,
      )
    ) {
      continue;
    }

    const withoutTags = trimmed
      .replace(/<\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?>/g, '')
      .replace(/<\/?[^>]+>/g, '')
      .trim();

    if (withoutTags) {
      cleanedLines.push(withoutTags);
    }
  }

  return formatTranscriptParagraphs(cleanedLines).markdown;
}

async function cleanupUnusedTempAudio(tempAudioFilePath: string): Promise<void> {
  const tempRoot = path.resolve(os.tmpdir());
  const resolved = path.resolve(tempAudioFilePath);
  const expectedPrefix = tempRoot.endsWith(path.sep) ? tempRoot : `${tempRoot}${path.sep}`;
  if (!resolved.startsWith(expectedPrefix)) return;

  await fs.promises.unlink(resolved).catch(() => {});
}

async function extractVideoAssetsWithYtDlp(
  input: AdapterInput,
  workDir: string,
): Promise<VideoExtractionAssets> {
  const sourceUrl = input.url ?? 'https://youtube.com';
  const platform = input.classification.platformName ?? 'Video Platform';

  if (input.audioFilePath) {
    return {
      title: `${platform} Video Transcript`,
      platform,
      sourceUrl,
      tempAudioFilePath: input.audioFilePath,
      hasYtDlpExtraction: true,
    };
  }

  const pythonBin = resolvePythonBinary();
  const { stdout } = await execFileAsync(
    pythonBin,
    [YTDLP_SCRIPT_PATH, '--url', sourceUrl, '--work-dir', workDir],
    {
      shell: false,
      timeout: 4 * 60 * 1000,
      maxBuffer: 15 * 1024 * 1024,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
      },
    },
  );

  const payload = JSON.parse(stdout.trim()) as PythonYtDlpPayload;

  let thumbnailPngBuffer: Buffer | undefined;
  if (payload.thumbnailPath) {
    const resolvedThumb = path.resolve(payload.thumbnailPath);
    if (resolvedThumb.startsWith(`${path.resolve(workDir)}${path.sep}`)) {
      thumbnailPngBuffer = await fs.promises.readFile(resolvedThumb).catch(() => undefined);
    }
  }

  return {
    title: payload.title || `${platform} Video`,
    creator: payload.creator || undefined,
    description: payload.description || undefined,
    platform,
    sourceUrl,
    nativeCaptions: payload.nativeCaptions || undefined,
    tempAudioFilePath: payload.tempAudioFilePath || undefined,
    thumbnailPngBuffer,
    thumbnailLabel: `${platform} video thumbnail`,
    hasYtDlpExtraction: true,
  };
}

export async function resolveVideoTranscriptAndAssemble(
  assets: VideoExtractionAssets,
  options?: {
    whisperModelSize?: string;
    language?: string;
  },
): Promise<AdapterRawOutput> {
  const cleanedNativeTranscript = assets.nativeCaptions
    ? cleanNativeCaptions(assets.nativeCaptions)
    : '';

  let finalTranscript = cleanedNativeTranscript;
  let engineLabel: EngineLabel = 'yt-dlp Captions';
  let transcriptEngineDetail = 'yt-dlp native captions';

  if (!finalTranscript && assets.tempAudioFilePath) {
    const whisperResult = await transcribeAudioFile({
      audioFilePath: assets.tempAudioFilePath,
      modelSize: options?.whisperModelSize,
      language: options?.language,
    });
    finalTranscript = whisperResult.transcriptMarkdown;
    engineLabel = 'yt-dlp + Faster-Whisper';
    transcriptEngineDetail = `faster-whisper (${whisperResult.modelSize}, ${whisperResult.language})`;
  } else if (assets.tempAudioFilePath) {
    await cleanupUnusedTempAudio(assets.tempAudioFilePath);
  }

  const rawImages: RawExtractedImage[] = [];
  if (assets.thumbnailPngBuffer) {
    rawImages.push({
      token: '{{IMG_0}}',
      pngBuffer: assets.thumbnailPngBuffer,
      sourceLabel: assets.thumbnailLabel ?? `${assets.platform} video thumbnail`,
    });
  }

  const title = assets.title?.trim() || `${assets.platform} Video`;
  const lines: string[] = [
    `# ${title}`,
    ``,
    `- **Platform:** ${assets.platform}`,
    ...(assets.creator ? [`- **Creator:** ${assets.creator}`] : []),
    `- **Source URL:** ${assets.sourceUrl}`,
    `- **Transcript Engine:** ${transcriptEngineDetail}`,
  ];

  if (rawImages.length > 0) {
    lines.push('', '{{IMG_0}}');
  }

  if (assets.description?.trim()) {
    lines.push('', '## Description', '', assets.description.trim());
  }

  lines.push(
    '',
    '## Transcript',
    '',
    finalTranscript || '*No spoken dialogue or captions found in video.*',
  );

  return {
    title,
    engineLabel,
    isScaffoldResponse: false,
    rawMarkdown: lines.join('\n'),
    rawImages,
  };
}

export const videoAdapter: ExtractionAdapter = {
  descriptor: {
    id: 'video_adapter',
    title: 'Video & Social Extractor',
    repositoryName: 'yt-dlp-master',
    handles: 'YouTube, Instagram, Facebook, TikTok, and X URLs',
    status: 'ready',
  },

  async execute(input: AdapterInput): Promise<AdapterRawOutput> {
    const workDir = path.join(os.tmpdir(), `marktdown-video-${crypto.randomUUID()}`);
    await fs.promises.mkdir(workDir, { recursive: true });

    try {
      const assets = await extractVideoAssetsWithYtDlp(input, workDir);
      return await resolveVideoTranscriptAndAssemble(assets, {
        whisperModelSize: input.whisperModelSize,
        language: input.language,
      });
    } finally {
      await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  },
};
